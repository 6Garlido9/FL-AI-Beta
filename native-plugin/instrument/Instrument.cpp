#ifdef __APPLE__
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#endif
#include "Engine.h"
#ifdef __APPLE__
#include <dlfcn.h>
#include <fcntl.h>
#include <unistd.h>
#define EXPORT extern "C" __attribute__((visibility("default")))
EXPORT bool bundleEntry(CFBundleRef) { return true; }
EXPORT bool bundleExit() { return true; }
constexpr size_t limit = 8 * 1024 * 1024;
#else
#include "Shared.h"
#include <objbase.h>

static HMODULE module;
BOOL WINAPI DllMain(HMODULE h,DWORD reason,LPVOID) {
    if(reason==DLL_PROCESS_ATTACH) module=h;
    return TRUE;
}
#define EXPORT extern "C" __declspec(dllexport)
EXPORT bool InitDll() { return true; }
EXPORT bool ExitDll() { return true; }
#endif
#include "Guest.h"
#define REFCOUNT std::atomic<uint32> refs{1}; \
    uint32 PLUGIN_API addRef() override {return ++refs;} \
    uint32 PLUGIN_API release() override {auto n=--refs;if(!n) delete this;return n;}

class Instrument final: public IComponent, public IAudioProcessor, public IEditController, public IProcessContextRequirements {
public:
    REFCOUNT
    Engine engine;
    Slot slot;
    template<class T> void processBlock(ProcessData& data,T** out){
        Gate::Guard guard(slot.gate,false);
        Guest* g=guard?slot.guest.get():nullptr;
        if(engine.guestReady!=bool(g)||slot.changed.exchange(false))engine.flush=true;
        engine.guestReady=g!=nullptr;
        engine.run(data,out);
        if(g)g->render(data,engine.routes.guest,out);
    }
    std::string snapshot;
#ifdef __APPLE__
    bool editorAttached=false;
    unsigned long version=0;
#else
    Shared* shared=nullptr;
    LONG version=0;
#endif
    IComponentHandler* handler=nullptr;
    ~Instrument() { setComponentHandler(nullptr); }
    tresult PLUGIN_API queryInterface(const TUID id,void** out) override {
        *out=nullptr;
        if(same(id,FUnknown_iid)||same(id,IPluginBase_iid)||same(id,IComponent_iid)) *out=static_cast<IComponent*>(this);
        else if(same(id,IAudioProcessor_iid)) *out=static_cast<IAudioProcessor*>(this);
        else if(same(id,IEditController_iid)) *out=static_cast<IEditController*>(this);
        else if(same(id,IProcessContextRequirements_iid)) *out=static_cast<IProcessContextRequirements*>(this);
        if (!*out) return kNoInterface;
        addRef();return kResultOk;
    }
    void poll() {
#ifndef __APPLE__
        if(!shared) return;
        LONG command=InterlockedExchange(&shared->audition,0);
        if(command) engine.audition=command>0;
        InterlockedExchange(&shared->tempo100,engine.tempo.load());
        InterlockedExchange(&shared->running,engine.running.load());
        InterlockedExchange(&shared->beat100,engine.beat.load());
        std::string text;
        if(shared->read(text,version)) acceptScore(std::move(text));
#endif
    }
    void acceptScore(std::string text) {
        if(text.size()<=limit && engine.publish(text)) {
            snapshot=std::move(text);
            IComponentHandler2* h=nullptr;
            if(handler && handler->queryInterface(IComponentHandler2_iid,(void**)&h)==kResultOk && h) {
                h->setDirty(true);h->release();
            }
        }
    }
    tresult PLUGIN_API initialize(FUnknown*) override {return kResultOk;}
    tresult PLUGIN_API terminate() override {return setComponentHandler(nullptr);}
    tresult PLUGIN_API getControllerClassId(TUID) override {return kResultFalse;}
    tresult PLUGIN_API setIoMode(IoMode) override {return kResultOk;}
    int32 PLUGIN_API getBusCount(MediaType type,BusDirection dir) override {
        return (type==kAudio && dir==kOutput)||type==kEvent;
    }
    tresult PLUGIN_API getBusInfo(MediaType type,BusDirection dir,int32 index,BusInfo& info) override {
        if(index || !getBusCount(type,dir)) return kInvalidArgument;
        info={}; info.mediaType=type; info.direction=dir;info.busType=kMain;
        info.channelCount=type==kAudio?2:16; info.flags=BusInfo::kDefaultActive;
        const char16_t* name=type==kAudio?u"Stereo":u"MIDI";
        std::copy_n(name,std::char_traits<char16_t>::length(name),info.name);
        return kResultOk;
    }
    tresult PLUGIN_API getRoutingInfo(RoutingInfo&,RoutingInfo&) override{return kNotImplemented;}
    tresult PLUGIN_API activateBus(MediaType t,BusDirection d,int32 i,TBool) override{
        return !i && getBusCount(t,d)?kResultOk:kInvalidArgument;
    }
    tresult PLUGIN_API setActive(TBool value) override {if(!value) engine.reset();return kResultOk;}
    tresult PLUGIN_API getState(IBStream* stream) override {
        if(!stream) return kInvalidArgument;
        poll();
        uint32 header[]={0x39304242,uint32(snapshot.size())};
        int32 n=0;
        if(stream->write(header,8,&n)!=kResultOk || n!=8) return kResultFalse;
        if(snapshot.empty()) return kResultOk;
        return stream->write(snapshot.data(),header[1],&n)==kResultOk && n==int32(header[1])?kResultOk:kResultFalse;
    }
    tresult PLUGIN_API setState(IBStream* stream) override {
        if(!stream) return kInvalidArgument;
        uint32 header[2]{};
        int32 n=0;
        if(stream->read(header,8,&n)!=kResultOk || n!=8 || header[0]!=0x39304242 || header[1]>limit) return kResultFalse;
        std::string state(header[1],0);
        if(header[1] && (stream->read(state.data(),header[1],&n)!=kResultOk || n!=int32(header[1])))return kResultFalse;
        if(!engine.publish(state)) return kResultFalse;
        snapshot=std::move(state);
#ifdef __APPLE__
        ++version;
#else
        if(shared) shared->put(snapshot,version);
#endif
        return kResultOk;
    }
    tresult PLUGIN_API setBusArrangements(SpeakerArrangement*,int32 ni,SpeakerArrangement* outputs,int32 no) override{
        return !ni && no==1 && outputs && outputs[0]==SpeakerArr::kStereo?kResultOk:kResultFalse;
    }
    tresult PLUGIN_API getBusArrangement(BusDirection d,int32 i,SpeakerArrangement& a) override{
        if(d!=kOutput || i) return kInvalidArgument;
        a=SpeakerArr::kStereo;return kResultOk;
    }
    tresult PLUGIN_API canProcessSampleSize(int32 size) override{return size==kSample32||size==kSample64?kResultOk:kResultFalse;}
    uint32 PLUGIN_API getLatencySamples() override{return 0;}
    uint32 PLUGIN_API getTailSamples() override{return 96000;}
    uint32 PLUGIN_API getProcessContextRequirements() override{return kNeedTempo|kNeedProjectTimeMusic|kNeedTransportState;}
    tresult PLUGIN_API setupProcessing(ProcessSetup& s) override{
        if(!(s.sampleRate>0) || canProcessSampleSize(s.symbolicSampleSize)!=kResultOk)return kResultFalse;
        slot.configure(s);engine.setup(s.sampleRate);return kResultOk;
    }
    tresult PLUGIN_API setProcessing(TBool on) override{if(!on)engine.reset();return kResultOk;}
    tresult PLUGIN_API process(ProcessData& data) override {
        if(data.numSamples<=0 || !data.numOutputs || !data.outputs)return kResultOk;
        auto& bus=data.outputs[0];
        if(bus.numChannels!=2 || !bus.channelBuffers32 || !bus.channelBuffers32[0] || !bus.channelBuffers32[1])return kResultFalse;
        if(data.symbolicSampleSize==kSample32)processBlock(data,bus.channelBuffers32);
        else processBlock(data,bus.channelBuffers64);
        return kResultOk;
    }
    tresult PLUGIN_API setComponentState(IBStream*) override{return kNotImplemented;}
    int32 PLUGIN_API getParameterCount() override{return 0;}
    tresult PLUGIN_API getParameterInfo(int32,ParameterInfo&) override{return kInvalidArgument;}
    tresult PLUGIN_API getParamStringByValue(ParamID,ParamValue,String128) override{return kInvalidArgument;}
    tresult PLUGIN_API getParamValueByString(ParamID,TChar*,ParamValue&) override{return kInvalidArgument;}
    ParamValue PLUGIN_API normalizedParamToPlain(ParamID,ParamValue v) override{return v;}
    ParamValue PLUGIN_API plainParamToNormalized(ParamID,ParamValue v) override{return v;}
    ParamValue PLUGIN_API getParamNormalized(ParamID) override{return 0;}
    tresult PLUGIN_API setParamNormalized(ParamID,ParamValue) override{return kInvalidArgument;}
    tresult PLUGIN_API setComponentHandler(IComponentHandler* h) override{
        if(h) h->addRef();
        if(handler) handler->release();
        handler=h;return kResultOk;
    }
    IPlugView* PLUGIN_API createView(FIDString name) override;
};

#ifdef __APPLE__
#include "MacEditor.h"
#else
class View final: public IPlugView {
    Instrument* owner;
    ViewRect size{0,0,1100,740};
    HWND window=nullptr;
    HANDLE mapping=nullptr, job=nullptr, process=nullptr;
    static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l) {
        auto self=reinterpret_cast<View*>(GetWindowLongPtrW(h,GWLP_USERDATA));
        if(self && msg==WM_TIMER) {
            auto owner=self->owner;
            owner->poll();
            auto command=InterlockedExchange(&owner->shared->guestCommand,0);
            if(command)owner->slot.command(command);
            if(owner->shared)InterlockedExchange(&owner->shared->guestStatus,owner->slot.status);
            if(self->process && WaitForSingleObject(self->process,0)==WAIT_OBJECT_0) {
                KillTimer(h,1);
                CreateWindowW(L"STATIC",L"Beat Buddy editor stopped. Reopen the instrument or check the installation.",
                    WS_VISIBLE|WS_CHILD,0,0,640,50,h,nullptr,module,nullptr);
            }
            return 0;
        }
        if(self && msg==WM_SIZE) {
            if(auto child=GetWindow(h,GW_CHILD))
                SetWindowPos(child,nullptr,0,0,LOWORD(l),HIWORD(l),SWP_NOZORDER|SWP_NOACTIVATE|SWP_ASYNCWINDOWPOS);
        }
        return DefWindowProcW(h,msg,w,l);
    }
public:
    REFCOUNT
    explicit View(Instrument* instrument):owner(instrument){owner->addRef();}
    ~View(){removed();owner->release();}
    tresult PLUGIN_API queryInterface(const TUID id,void** out) override {
        *out=nullptr;
        if(!same(id,FUnknown_iid)&&!same(id,IPlugView_iid))return kNoInterface;
        *out=static_cast<IPlugView*>(this);addRef();return kResultOk;
    }
    tresult PLUGIN_API isPlatformTypeSupported(FIDString type) override {
        return type && !strcmp(type,"HWND")?kResultOk:kResultFalse;
    }
    tresult PLUGIN_API attached(void* parent,FIDString type) override {
        if(!parent || isPlatformTypeSupported(type)!=kResultOk || window || owner->shared)return kResultFalse;
        GUID guid{};
        if(FAILED(CoCreateGuid(&guid)))return kResultFalse;
        wchar_t key[48];StringFromGUID2(guid,key,48);
        std::wstring name=std::wstring(L"Local\\BeatBuddy")+key;
        mapping=CreateFileMappingW(INVALID_HANDLE_VALUE,nullptr,PAGE_READWRITE,0,sizeof(Shared),name.c_str());
        if(!mapping)return kResultFalse;
        owner->shared=(Shared*)MapViewOfFile(mapping,FILE_MAP_ALL_ACCESS,0,0,sizeof(Shared));
        if(!owner->shared){removed();return kResultFalse;}
        owner->shared->put(owner->snapshot,owner->version);
        WNDCLASSW cls{};cls.hInstance=module;cls.lpfnWndProc=proc;cls.lpszClassName=L"BeatBuddy09Frame";
        cls.hbrBackground=(HBRUSH)GetStockObject(BLACK_BRUSH);
        RegisterClassW(&cls);
        window=CreateWindowExW(0,cls.lpszClassName,L"",WS_CHILD|WS_VISIBLE|WS_CLIPCHILDREN,
            0,0,size.getWidth(),size.getHeight(),(HWND)parent,nullptr,module,nullptr);
        if(!window){removed();return kResultFalse;}
        SetWindowLongPtrW(window,GWLP_USERDATA,(LONG_PTR)this);
        auto dir=moduleDir(module);
        auto exe=dir+L"BeatBuddyEditor.exe";
        auto cmd=L"\""+exe+L"\" "+std::to_wstring((uintptr_t)window)+L" "+name;
        STARTUPINFOW startup{};startup.cb=sizeof(startup);
        PROCESS_INFORMATION pi{};
        job=CreateJobObjectW(nullptr,nullptr);
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION info{};
        info.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if(!job || !SetInformationJobObject(job,JobObjectExtendedLimitInformation,&info,sizeof(info)) ||
           !CreateProcessW(exe.c_str(),cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
                           nullptr,dir.c_str(),&startup,&pi)) {removed();return kResultFalse;}
        process=pi.hProcess;
        if(!AssignProcessToJobObject(job,process)){
            TerminateProcess(process,1);CloseHandle(pi.hThread);removed();return kResultFalse;
        }
        ResumeThread(pi.hThread);CloseHandle(pi.hThread);
        SetTimer(window,1,25,nullptr);
        return kResultOk;
    }
    tresult PLUGIN_API removed() override {
        if(!mapping)return kResultOk;
        if(window)KillTimer(window,1);
        owner->poll();
        owner->engine.audition=0;
        if(owner->slot.guest)owner->slot.guest->hide();
        if(job)CloseHandle(job);
        if(process)CloseHandle(process);
        if(window && IsWindow(window))DestroyWindow(window);
        UnregisterClassW(L"BeatBuddy09Frame",module);
        if(owner->shared)UnmapViewOfFile(owner->shared);
        CloseHandle(mapping);
        owner->shared=nullptr;window=nullptr;mapping=job=process=nullptr;
        return kResultOk;
    }
    tresult PLUGIN_API getSize(ViewRect* r) override {if(!r)return kInvalidArgument;*r=size;return kResultOk;}
    tresult PLUGIN_API onSize(ViewRect* r) override {
        if(!r)return kInvalidArgument;
        size=*r;
        if(window)MoveWindow(window,0,0,size.getWidth(),size.getHeight(),TRUE);
        return kResultOk;
    }
    tresult PLUGIN_API canResize() override{return kResultTrue;}
    tresult PLUGIN_API checkSizeConstraint(ViewRect* r) override{
        if(!r)return kInvalidArgument;
        r->right=r->left+std::clamp<int>(r->getWidth(),640,4096);
        r->bottom=r->top+std::clamp<int>(r->getHeight(),420,2160);
        return kResultTrue;
    }
    tresult PLUGIN_API setFrame(IPlugFrame*) override{return kResultOk;}
    tresult PLUGIN_API onFocus(TBool) override{return kResultOk;}
    tresult PLUGIN_API onKeyDown(char16,int16,int16) override{return kResultFalse;}
    tresult PLUGIN_API onKeyUp(char16,int16,int16) override{return kResultFalse;}
    tresult PLUGIN_API onWheel(float) override{return kResultFalse;}
};

#endif
IPlugView* Instrument::createView(FIDString name) {
    return name && !strcmp(name,"editor")?new View(this):nullptr;
}

class Factory final: public IPluginFactory2 {
public:
    tresult PLUGIN_API queryInterface(const TUID id,void** out) override {
        *out=nullptr;
        if(!same(id,FUnknown_iid)&&!same(id,IPluginFactory_iid)&&!same(id,IPluginFactory2_iid))return kNoInterface;
        *out=static_cast<IPluginFactory2*>(this);return kResultOk;
    }
    uint32 PLUGIN_API addRef() override {return 1;}
    uint32 PLUGIN_API release() override {return 1;}
    tresult PLUGIN_API getFactoryInfo(PFactoryInfo* info) override {
        *info=PFactoryInfo("Beat Buddy","","",0);return kResultOk;
    }
    int32 PLUGIN_API countClasses() override{return 1;}
    tresult PLUGIN_API getClassInfo(int32 i,PClassInfo* info) override {
        if(i)return kInvalidArgument;
        *info=PClassInfo(instrumentId,PClassInfo::kManyInstances,kVstAudioEffectClass,"Beat Buddy");return kResultOk;
    }
    tresult PLUGIN_API getClassInfo2(int32 i,PClassInfo2* info) override {
        if(i)return kInvalidArgument;
        *info=PClassInfo2(instrumentId,PClassInfo::kManyInstances,kVstAudioEffectClass,"Beat Buddy",0,
            "Instrument|Synth","Beat Buddy","1.2.0",kVstVersionString);
        return kResultOk;
    }
    tresult PLUGIN_API createInstance(FIDString cid,FIDString iid,void** out) override {
        *out=nullptr;
        if(!same(cid,instrumentId))return kNoInterface;
        auto obj=new Instrument;
        auto result=obj->queryInterface(iid,out);
        obj->release();return result;
    }
};
EXPORT IPluginFactory* GetPluginFactory(){static Factory factory;return &factory;}
