#pragma once
#include "Routes.h"
#include "pluginterfaces/vst/ivsthostapplication.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include <memory>
struct Gate {
    std::atomic_flag flag=ATOMIC_FLAG_INIT;
    struct Guard {
        Gate& gate;
        bool locked;
        Guard(Gate& gate,bool wait=true):gate(gate){
            do {locked=!gate.flag.test_and_set(std::memory_order_acquire);}while(wait&&!locked);
        }
        ~Guard(){if(locked)gate.flag.clear(std::memory_order_release);}
        explicit operator bool() const{return locked;}
    };
};
#ifdef __APPLE__
#import <Cocoa/Cocoa.h>
#include <dlfcn.h>
#else
#include <commdlg.h>
#endif

// The processor owns these adapters for the lifetime of the guest.
#define ADAPTER(Type) \
    uint32 PLUGIN_API addRef() override {return 1;} \
    uint32 PLUGIN_API release() override {return 1;} \
    tresult PLUGIN_API queryInterface(const TUID id,void** out) override { \
        *out=same(id,Type##_iid)||same(id,FUnknown_iid)?static_cast<Type*>(this):nullptr; \
        return *out?kResultOk:kNoInterface; }
struct GuestPoint final:IParamValueQueue {
    ADAPTER(IParamValueQueue)
    ParamID key{};
    ParamValue value{};
    ParamID PLUGIN_API getParameterId() override{return key;}
    int32 PLUGIN_API getPointCount() override{return 1;}
    tresult PLUGIN_API getPoint(int32 i,int32& offset,ParamValue& v) override{
        offset=0;v=value;return i?kInvalidArgument:kResultOk;
    }
    tresult PLUGIN_API addPoint(int32,ParamValue v,int32& i) override{i=0;value=v;return kResultOk;}
};
struct Changes final:IParameterChanges {
    ADAPTER(IParameterChanges)
    std::array<GuestPoint,1024> points;
    int count=0;
    int32 PLUGIN_API getParameterCount() override{return count;}
    IParamValueQueue* PLUGIN_API getParameterData(int32 i) override{return i>=0&&i<count?&points[i]:nullptr;}
    IParamValueQueue* PLUGIN_API addParameterData(const ParamID& key,int32& index) override{
        if(count==int(points.size()))return nullptr;
        index=count++;points[index].key=key;return &points[index];
    }
};
struct GuestContext final:IHostApplication,IComponentHandler {
    uint32 PLUGIN_API addRef() override{return 1;}
    uint32 PLUGIN_API release() override{return 1;}
    tresult PLUGIN_API queryInterface(const TUID id,void** out) override{
        *out=nullptr;
        if(same(id,IHostApplication_iid)||same(id,FUnknown_iid))*out=static_cast<IHostApplication*>(this);
        if(same(id,IComponentHandler_iid))*out=static_cast<IComponentHandler*>(this);
        return *out?kResultOk:kNoInterface;
    }
    tresult PLUGIN_API getName(String128 name) override{std::copy_n(u"Beat Buddy",11,name);return kResultOk;}
    tresult PLUGIN_API createInstance(TUID,TUID,void** out) override{*out=nullptr;return kNoInterface;}
    tresult PLUGIN_API beginEdit(ParamID) override{return kResultOk;}
    tresult PLUGIN_API endEdit(ParamID) override{return kResultOk;}
    std::array<std::pair<ParamID,ParamValue>,1024> edits{};
    std::atomic<unsigned> read{0},write{0};
    tresult PLUGIN_API performEdit(ParamID id,ParamValue v) override{
        unsigned w=write.load();
        if(w-read.load()>=edits.size())return kResultFalse;
        edits[w%edits.size()]={id,v};write.store(w+1);return kResultOk;
    }
    tresult PLUGIN_API restartComponent(int32) override{return kNotImplemented;}
    Changes changes;
    void drain(){
        unsigned r=read.load(),end=write.load();
        changes.count=0;
        while(r!=end){
            auto& e=edits[r++%edits.size()];
            int i=0;
            while(i<changes.count && changes.points[i].key!=e.first)++i;
            if(i==changes.count)++changes.count;
            changes.points[i].key=e.first;changes.points[i].value=e.second;
        }
        read.store(r);
    }
};
#undef ADAPTER

class Guest {
    GuestContext context;
    IPluginFactory* factory=nullptr;
    IComponent* component=nullptr;
    IAudioProcessor* processor=nullptr;
    IEditController* control=nullptr;
    IConnectionPoint *a=nullptr,*b=nullptr;
    bool initialized=false,separate=false,active=false,processing=false;
    IPlugView* view=nullptr;
    std::vector<float> left,right;
    std::array<char,65> name{};
#ifdef __APPLE__
    NSWindow* window=nil;
    CFBundleRef bundle=nullptr;
    void* library=nullptr;
#else
    HWND window=nullptr;
    HMODULE library=nullptr;
#endif
    bool (*exitModule)()=nullptr;
public:
    ~Guest(){
        hide();
        stop();
        if(a&&b){a->disconnect(b);b->disconnect(a);}
        if(a)a->release();
        if(b)b->release();
        if(control){
            control->setComponentHandler(nullptr);
            if(separate)control->terminate();
            control->release();
        }
        if(processor)processor->release();
        if(component){if(initialized)component->terminate();component->release();}
        if(factory)factory->release();
        if(exitModule)exitModule();
#ifdef __APPLE__
        if(library)dlclose(library);
        if(bundle)CFRelease(bundle);
#else
        if(library)FreeLibrary(library);
#endif
    }
    bool connect(IPluginFactory* f,const char* excluded=instrumentId){
        factory=f;
        if(!factory)return false;
        PClassInfo info{};
        for(int i=0;i<factory->countClasses() && i<512;i++){
            if(factory->getClassInfo(i,&info)!=kResultOk || strcmp(info.category,kVstAudioEffectClass) ||
               same(info.cid,excluded))continue;
            if(factory->createInstance(info.cid,IComponent_iid,(void**)&component)==kResultOk && component)break;
            component=nullptr;
        }
        if(!component)return false;
        memcpy(name.data(),info.name,64);
        auto host=static_cast<IHostApplication*>(&context);
        if(component->initialize(host)!=kResultOk)return false;
        initialized=true;
        if(component->getBusCount(kEvent,kInput)<1 || component->getBusCount(kAudio,kInput)!=0 ||
           component->getBusCount(kAudio,kOutput)!=1 ||
           component->queryInterface(IAudioProcessor_iid,(void**)&processor)!=kResultOk || !processor)return false;
        if(component->queryInterface(IEditController_iid,(void**)&control)!=kResultOk){
            TUID cid{};
            if(component->getControllerClassId(cid)==kResultOk &&
               factory->createInstance(cid,IEditController_iid,(void**)&control)==kResultOk && control){
                if(control->initialize(host)!=kResultOk){control->release();control=nullptr;}
                else separate=true;
            }
        }
        if(control){
            control->setComponentHandler(&context);
            if(separate){
                component->queryInterface(IConnectionPoint_iid,(void**)&a);
                control->queryInterface(IConnectionPoint_iid,(void**)&b);
                if(a&&b){a->connect(b);b->connect(a);}
            }
        }
        return true;
    }
    void stop(){
        if(processing)processor->setProcessing(false);
        if(active)component->setActive(false);
        processing=active=false;
    }
    bool prepare(ProcessSetup s){
        stop();
        if(!processor || s.maxSamplesPerBlock<1 || s.maxSamplesPerBlock>1048576 ||
           processor->canProcessSampleSize(kSample32)!=kResultOk)return false;
        SpeakerArrangement layout=SpeakerArr::kStereo;
        processor->setBusArrangements(nullptr,0,&layout,1);
        if(processor->getBusArrangement(kOutput,0,layout)!=kResultOk || layout!=SpeakerArr::kStereo)return false;
        s.symbolicSampleSize=kSample32;
        left.resize(s.maxSamplesPerBlock);right.resize(s.maxSamplesPerBlock);
        component->activateBus(kAudio,kOutput,0,true);
        component->activateBus(kEvent,kInput,0,true);
        if(processor->setupProcessing(s)!=kResultOk || component->setActive(true)!=kResultOk)return false;
        active=true;processor->setProcessing(true);processing=true;
        return true;
    }
    template<class T> void render(ProcessData& outer,BlockEvents& events,T** dest){
        int n=outer.numSamples;
        if(!processing || n<1 || size_t(n)>left.size())return;
        float* buffers[]={left.data(),right.data()};
        for(auto ptr:buffers)std::fill_n(ptr,n,0.f);
        AudioBusBuffers bus{};bus.numChannels=2;bus.channelBuffers32=buffers;
        ProcessData d{};
        d.processMode=outer.processMode;d.symbolicSampleSize=kSample32;d.numSamples=n;
        d.numOutputs=1;d.outputs=&bus;d.inputEvents=&events;
        ProcessContext copy{};
        if(outer.processContext){copy=*outer.processContext;d.processContext=&copy;}
        context.drain();d.inputParameterChanges=&context.changes;
        if(processor->process(d)!=kResultOk)return;
        for(int c=0;c<2;++c)for(int i=0;i<n;++i){
            float x=buffers[c][i];
            if(x && std::isfinite(x)){
                dest[c][i]=T(std::clamp(double(dest[c][i])+.7*x,-1.,1.));
                outer.outputs[0].silenceFlags&=~(1ULL<<c);
            }
        }
    }
    // Only the native file chooser can supply a module. Never resolve a
    // path from a score, web message, or saved project.
    int choose(){
#ifdef __APPLE__
        NSOpenPanel* picker=[NSOpenPanel openPanel];
        picker.allowedFileTypes=@[@"vst3"];
        picker.message=@"Choose a trusted VST3 instrument. It runs inside your DAW.";
        if([picker runModal]!=NSModalResponseOK)return 0;
        NSURL* url=picker.URL;
        if(![url.pathExtension.lowercaseString isEqualToString:@"vst3"])return -1;
        bundle=CFBundleCreate(nullptr,(__bridge CFURLRef)url);
        if(!bundle)return -1;
        NSURL* exe=CFBridgingRelease(CFBundleCopyExecutableURL(bundle));
        if(!exe)return -1;
        library=dlopen(exe.fileSystemRepresentation,RTLD_LOCAL|RTLD_NOW);
        if(!library)return -1;
        auto entry=(bool(*)(CFBundleRef))dlsym(library,"bundleEntry");
        if(entry&&!entry(bundle))return -1;
        exitModule=(bool(*)())dlsym(library,"bundleExit");
        auto get=(IPluginFactory*(*)())dlsym(library,"GetPluginFactory");
#else
        wchar_t file[32768]{};
        OPENFILENAMEW dialog{};dialog.lStructSize=sizeof(dialog);dialog.hwndOwner=GetActiveWindow();
        dialog.lpstrTitle=L"Choose a trusted VST3 instrument to run in your DAW";
        dialog.lpstrFilter=L"VST3 instrument (*.vst3)\0*.vst3\0";
        dialog.lpstrFile=file;dialog.nMaxFile=32768;
        dialog.Flags=OFN_FILEMUSTEXIST|OFN_NOCHANGEDIR|OFN_PATHMUSTEXIST|OFN_DONTADDTORECENT;
        if(!GetOpenFileNameW(&dialog))return 0;
        if(!dialog.nFileExtension||_wcsicmp(file+dialog.nFileExtension,L"vst3"))return -1;
        library=LoadLibraryExW(file,nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
        if(!library)return -1;
        auto entry=(bool(*)())GetProcAddress(library,"InitDll");
        if(entry&&!entry())return -1;
        exitModule=(bool(*)())GetProcAddress(library,"ExitDll");
        auto get=(IPluginFactory*(*)())GetProcAddress(library,"GetPluginFactory");
#endif
        return get&&connect(get())?1:-1;
    }
    void hide(){
        if(view){view->removed();view->release();view=nullptr;}
#ifdef __APPLE__
        [window close];window=nil;
#else
        if(window)DestroyWindow(window);
        window=nullptr;
#endif
    }
#ifndef __APPLE__
    static LRESULT CALLBACK popup(HWND h,UINT m,WPARAM w,LPARAM l){
        if(m==WM_CLOSE){ShowWindow(h,SW_HIDE);return 0;}
        return DefWindowProcW(h,m,w,l);
    }
#endif
    bool show(){
        if(!view){
            if(!control||!(view=control->createView("editor")))return false;
            ViewRect rect{};
            if(view->getSize(&rect)!=kResultOk||rect.getWidth()<1||rect.getHeight()<1||
               rect.getWidth()>8192||rect.getHeight()>8192){view->release();view=nullptr;return false;}
#ifdef __APPLE__
            window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,rect.getWidth(),rect.getHeight())
                styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable backing:NSBackingStoreBuffered defer:NO];
            window.releasedWhenClosed=NO;
            window.title=[NSString stringWithUTF8String:name.data()]?:@"VST3";
            [window center];
            bool ok=view->attached((__bridge void*)window.contentView,"NSView")==kResultOk;
#else
            DWORD style=WS_OVERLAPPED|WS_CAPTION|WS_SYSMENU|WS_CLIPCHILDREN;
            RECT r{0,0,rect.getWidth(),rect.getHeight()};
            AdjustWindowRect(&r,style,FALSE);
            window=CreateWindowA("STATIC",name.data(),style,CW_USEDEFAULT,CW_USEDEFAULT,
                r.right-r.left,r.bottom-r.top,nullptr,nullptr,nullptr,nullptr);
            if(window)SetWindowLongPtrW(window,GWLP_WNDPROC,(LONG_PTR)popup);
            bool ok=window&&view->attached(window,"HWND")==kResultOk;
#endif
            if(!ok){view->release();view=nullptr;hide();return false;}
        }
#ifdef __APPLE__
        [window makeKeyAndOrderFront:nil];
#else
        ShowWindow(window,SW_SHOW);SetForegroundWindow(window);
#endif
        return true;
    }
};

// The UI owns module lifetime. Audio never waits on the picker or guest editor.
struct Slot {
    Gate gate;
    std::unique_ptr<Guest> guest;
    ProcessSetup setup{kRealtime,kSample32,1024,44100};
    int status=0;
    bool busy=false;
    std::atomic<bool> changed{false};
    void configure(ProcessSetup s){
        Gate::Guard lock(gate);
        setup=s;
        if(guest && !guest->prepare(s)){guest.reset();status=-1;}
        changed=true;
    }
    void command(int action){
        if(busy)return;
        busy=true;
        if(action==1){
            auto candidate=std::make_unique<Guest>();
            int result=candidate->choose();
            if(result){
                if(result>0 && candidate->prepare(setup)){
                    {Gate::Guard lock(gate);guest.swap(candidate);changed=true;}
                    status=guest->show()?1:2;
                }else status=guest?-2:-1;
            }
        }else if(action==2 && guest)status=guest->show()?1:2;
        else if(action==3){
            std::unique_ptr<Guest> old;
            {Gate::Guard lock(gate);old.swap(guest);changed=true;}
            status=0;
        }
        busy=false;
    }
};
