#ifdef __APPLE__
#import <Cocoa/Cocoa.h>
#endif
// Standalone VST3 smoke host. No DAW, project files or system installation required.
#include "Engine.h"
#include <iostream>
#ifdef __APPLE__
#include <dlfcn.h>
#else
#include <objbase.h>
#endif
#include "Guest.h"
#define CHECK(condition) do { if(!(condition)){std::cerr<<"Failed line "<<__LINE__<<": "<<#condition<<std::endl;return 1;} } while(0)
struct Stream final:IBStream {
    std::string bytes;
    size_t pos=0;
    tresult PLUGIN_API queryInterface(const TUID,void**) override{return kNoInterface;}
    uint32 PLUGIN_API addRef() override{return 1;}
    uint32 PLUGIN_API release() override{return 1;}
    tresult PLUGIN_API read(void* buf,int32 n,int32* read) override{
        if(pos+n>bytes.size())return kResultFalse;
        memcpy(buf,bytes.data()+pos,n);pos+=n;if(read)*read=n;return kResultOk;
    }
    tresult PLUGIN_API write(void* buf,int32 n,int32* written) override{
        bytes.append((char*)buf,n);if(written)*written=n;return kResultOk;
    }
    tresult PLUGIN_API tell(Steinberg::int64* p) override{*p=pos;return kResultOk;}
    tresult PLUGIN_API seek(Steinberg::int64,int32,Steinberg::int64*) override{return kNotImplemented;}
};
struct Events final:IEventList {
    tresult PLUGIN_API queryInterface(const TUID,void**) override{return kNoInterface;}
    uint32 PLUGIN_API addRef() override{return 1;}
    uint32 PLUGIN_API release() override{return 1;}
    int32 PLUGIN_API getEventCount() override{return 1;}
    tresult PLUGIN_API addEvent(Event&) override{return kNotImplemented;}
    tresult PLUGIN_API getEvent(int32,Event& e) override{
        e={}; e.type=Event::kNoteOnEvent;e.sampleOffset=64;e.noteOn.pitch=69;e.noteOn.velocity=.8f;
        return kResultOk;
    }
};
#ifndef __APPLE__
static std::wstring editorTitle;
static BOOL CALLBACK findWindow(HWND h,LPARAM) {
    wchar_t cls[120]{},title[240]{};
    GetClassNameW(h,cls,120);
    if(wcscmp(cls,L"BeatBuddy09Studio")==0) {
        GetWindowTextW(h,title,240);
        editorTitle=title;
    }
    return TRUE;
}
#endif
int main(int argc,char** argv) {
    CHECK(argc>=2);
#ifdef __APPLE__
    auto dll=dlopen(argv[1],RTLD_NOW|RTLD_LOCAL);
    if(!dll)std::cerr<<dlerror()<<std::endl;
    CHECK(dll);
    auto get=(IPluginFactory*(*)())dlsym(dll,"GetPluginFactory");
#else
    auto dll=LoadLibraryA(argv[1]);
    CHECK(dll);
    auto get=(IPluginFactory*(*)())GetProcAddress(dll,"GetPluginFactory");
#endif
    CHECK(get);
    auto factory=get();
    IPluginFactory2* f=nullptr;
    CHECK(factory->queryInterface(IPluginFactory2_iid,(void**)&f)==0);
    PClassInfo2 info;
    CHECK(f->getClassInfo2(0,&info)==0 && !strcmp(info.subCategories,"Instrument|Synth"));
    IComponent* c=nullptr;
    CHECK(f->createInstance(info.cid,IComponent_iid,(void**)&c)==0 && c);
    CHECK(c->initialize(nullptr)==0);
    CHECK(c->getBusCount(kAudio,kOutput)==1 && c->getBusCount(kEvent,kInput)==1);
    IAudioProcessor* audio=nullptr;
    IEditController* control=nullptr;
    CHECK(c->queryInterface(IAudioProcessor_iid,(void**)&audio)==0);
    CHECK(c->queryInterface(IEditController_iid,(void**)&control)==0);
    // A one-frame positive impulse must be silent after resampling to 48 kHz.
    Stream drum;
    std::string impulse = "4 120 1 1 0 1 36 3 1 0\n{\"kit\":\"7fff:::::\"}";
    uint32 dh[]={0x39304242,uint32(impulse.size())};
    drum.bytes=std::string((char*)dh,8)+impulse;
    CHECK(c->setState(&drum)==0);
    Stream state;
    std::string score=R"(4 120 1 1 0 1 60 0 1 0
{"kit":"7fff:::::","sync":true,"arrangement":{"title":"Recall test","bars":4,"bpm":120,"tracks":[{"role":"melody","name":"Lead","notes":[{"pitch":60,"velocity":112,"startBeat":0,"durationBeats":1}]}]}})";
    uint32 header[]={0x39304242,uint32(score.size())};
    state.bytes=std::string((char*)header,8)+score;


    ProcessSetup setup{kRealtime,kSample32,512,48000};
    CHECK(audio->setupProcessing(setup)==0);
    c->setActive(true);audio->setProcessing(true);
    ProcessContext context{};
    context.tempo=137;context.sampleRate=48000;
    context.state=ProcessContext::kTempoValid|ProcessContext::kProjectTimeMusicValid|ProcessContext::kPlaying;
    ProcessData data;
    data.numOutputs=1;data.numSamples=512;data.processContext=&context;
    AudioBusBuffers bus;
    float l[512]{},r[512]{};
    float* buffers[]={l,r};
    bus.numChannels=2;bus.channelBuffers32=buffers;
    data.outputs=&bus;
    CHECK(audio->process(data)==0 && !bus.silenceFlags);
    CHECK(l[0]>.4f && r[0]>.4f && l[2]==0 && l[100]==0);
    audio->setProcessing(false);c->setActive(false);
    CHECK(c->setState(&state)==0);
    Stream roundtrip;
    CHECK(c->getState(&roundtrip)==0 && roundtrip.bytes==state.bytes);
    c->setActive(true);audio->setProcessing(true);
    CHECK(audio->process(data)==0 && !bus.silenceFlags);
    CHECK(std::abs(l[100])>.001f && std::abs(r[100])>.001f);
    context.projectTimeMusic=3;
    CHECK(audio->process(data)==0 && bus.silenceFlags==3);
    context.projectTimeMusic=16;
    CHECK(audio->process(data)==0 && !bus.silenceFlags);
    context.state&=~ProcessContext::kPlaying;
    CHECK(audio->process(data)==0 && bus.silenceFlags==3);
    Events events;
    data.inputEvents=&events;
    CHECK(audio->process(data)==0 && !bus.silenceFlags && l[63]==0 && l[99]!=0);
    audio->setProcessing(false);c->setActive(false);
    setup.symbolicSampleSize=kSample64;data.symbolicSampleSize=kSample64;
    double dl[512]{},dr[512]{};double* doubles[]={dl,dr};
    bus.channelBuffers64=doubles;
    CHECK(audio->setupProcessing(setup)==0);
    c->setActive(true);audio->setProcessing(true);
    data.inputEvents=nullptr;context.state|=ProcessContext::kPlaying;
    CHECK(audio->process(data)==0 && !bus.silenceFlags && std::isfinite(dr[95]));
    CHECK(c->getBusCount(kEvent,kOutput)==1);
    auto output=std::make_unique<BlockEvents>();
    data.outputEvents=output.get();
    Engine routing;
    routing.setup(48000);
    context.tempo=120;context.projectTimeMusic=0;
    CHECK(routing.publish("4 120 1 1 0.005 0.005 60 64 1 0\n{}"));
    routing.run(data,doubles);
    CHECK(bus.silenceFlags==3 && output->count==2);
    auto& on=output->items[0];auto& off=output->items[1];
    CHECK(on.type==Event::kNoteOnEvent && on.noteOn.channel==15 && on.sampleOffset==120);
    CHECK(off.type==Event::kNoteOffEvent && off.noteOff.noteId==on.noteOn.noteId && off.sampleOffset==240);
    output->count=0;
    CHECK(routing.publish("4 120 1 1 0 1 60 4 1 0\n{}"));
    routing.run(data,doubles);
    context.projectTimeMusic=2;
    routing.run(data,doubles);
    CHECK(output->count==2 && off.type==Event::kNoteOffEvent && off.sampleOffset==0);
    context.projectTimeMusic=.25;
    routing.run(data,doubles);
    context.state&=~ProcessContext::kPlaying;
    routing.run(data,doubles);
    CHECK(output->count==4 && output->items[3].type==Event::kNoteOffEvent);
    data.outputEvents=nullptr;
    context.state|=ProcessContext::kPlaying;
    context.projectTimeMusic=0;
    // Use a second instance of the compiled instrument as a deterministic
    // stereo synth fixture. Normal selection rejects Beat Buddy itself.
    {
        auto rejected=std::make_unique<Guest>();
        factory->addRef();CHECK(!rejected->connect(factory));
        auto guest=std::make_unique<Guest>();
        TUID fixture{};factory->addRef();CHECK(guest->connect(factory,fixture));
        CHECK(guest->prepare(setup));
        CHECK(routing.publish("4 120 1 1 0 1 69 68 1 0\n{}"));
        routing.guestReady=true;
        routing.run(data,doubles);
        CHECK(bus.silenceFlags==3 && routing.routes.guest.count==1);
        guest->render(data,routing.routes.guest,doubles);
        CHECK(!bus.silenceFlags && std::abs(dl[100])>.001 && std::abs(dr[100])>.001);
        routing.guestReady=false;
        routing.run(data,doubles);
        CHECK(!bus.silenceFlags);
    }
    context.tempo=137;
    std::cout<<"PASS MIDI output timing, seek, stop, hosted VST3 stereo audio and fallback"<<std::endl;
    Engine bank;
    bank.setup(48000);
    std::string sample="4 120 1 1 0 1 60 72 1 0 banks 1 0 0 .002 .2 0 0 0 .1 .1 .1 1 0 127 60 1 AEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEA=\n{}";
    CHECK(bank.publish(sample));
    bank.run(data,doubles);
    CHECK(!bus.silenceFlags && dl[200]>.25 && dr[200]>.25);
    CHECK(!bank.publish("4 120 1 1 0 1 60 72 1 0 banks 1 0 0 .002 .2 0 0 0 .1 .1 .1 1 0 127 60 100 ####\n{}"));
    CHECK(bank.publish(score));
    bank.run(data,doubles);
    CHECK(std::isfinite(dr[100]));
    std::cout<<"PASS PCM bank, sustained playback, invalid zone rejection and legacy recall"<<std::endl;
    Engine local;
    local.setup(48000);
    CHECK(local.publish(score));
    context.state&=~ProcessContext::kPlaying;
    local.audition=1;
    local.run(data,doubles);
    CHECK(local.running==2 && local.tempo==13700 && !bus.silenceFlags);
    local.audition=0;
    local.run(data,doubles);
    CHECK(bus.silenceFlags==3);
    context.state|=ProcessContext::kPlaying;
    CHECK(!local.publish("64 120 1 1 0 1 999 3 1 0\n{}"));
    std::cout<<"PASS factory, instrument, MIDI, stereo 32/64, custom drums, state, host transport, seek and loop"<<std::endl;
    CHECK(!local.publish("4 120 1 0\n{\"kit\":\"z:::::\"}"));
    std::string wave;
    for(int i=0;i<16000;i++) wave+=i<8000?"4000":"c000";
    CHECK(local.publish("4 120 1 0 loop 1 0 1011\n{\"breakAudio\":\"1:"+wave+"\",\"kit\":\"7fff:::::\"}"));
    context.projectTimeMusic=0;
    local.run(data,doubles);
    CHECK(dl[0]>.3 && dr[0]>.3);
    context.projectTimeMusic=2.1;
    local.run(data,doubles);
    CHECK(dl[0]<-.3);
    context.projectTimeMusic=4;
    local.run(data,doubles);
    CHECK(bus.silenceFlags==3);
    context.tempo=172;
    context.projectTimeMusic=8;
    local.run(data,doubles);
    CHECK(dl[0]>.3);
    CHECK(!local.publish("4 120 1 0 loop 1 0 1\n{\"breakAudio\":\"1:"+wave+"\",\"sync\":true}"));
    std::cout<<"PASS break phase, tempo, seek and silent bars"<<std::endl;
    if(argc==3 && !strcmp(argv[2],"--bank")){
        std::string header,json;
        CHECK(std::getline(std::cin,header)&&std::getline(std::cin,json));
        CHECK(bank.publish(header+"\n"+json));
        context.projectTimeMusic=0;
        bank.run(data,doubles);
        CHECK(!bus.silenceFlags);
        for(int i=0;i<512;i++)CHECK(std::isfinite(dl[i])&&std::isfinite(dr[i]));
        std::cout<<"PASS Studio to native five-track sample and synth bank"<<std::endl;
    }else if(argc==3) {
#ifdef __APPLE__
        @autoreleasepool {
            [NSApplication sharedApplication];
            NSView* parent=[[NSView alloc] initWithFrame:NSMakeRect(0,0,1100,740)];
            auto view=control->createView("editor");CHECK(view);
            CHECK(view->attached((__bridge void*)parent,"NSView")==0);
            ViewRect rect{0,0,960,640};
            CHECK(view->onSize(&rect)==0);
            NSDate* until=[NSDate dateWithTimeIntervalSinceNow:25];
            while ([until timeIntervalSinceNow]>0 && ![parent.subviews.firstObject.identifier isEqualToString:@"BeatBuddyRestored"])
                [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
            CHECK([parent.subviews.firstObject.identifier isEqualToString:@"BeatBuddyRestored"]);
            view->removed();view->release();
        }
#else
        auto parent=CreateWindowW(L"STATIC",L"Beat Buddy test",WS_OVERLAPPEDWINDOW,0,0,1140,840,nullptr,nullptr,nullptr,nullptr);
        CHECK(parent);
        auto view=control->createView("editor");CHECK(view);
        CHECK(view->attached(parent,"HWND")==0);
        ViewRect rect{0,0,960,640};
        CHECK(view->onSize(&rect)==0);
        auto start=GetTickCount64();
        MSG msg;
        while(GetTickCount64()-start<18000) {
            while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}
            EnumChildWindows(parent,findWindow,0);
            if(editorTitle==L"Beat Buddy restored")break;
            Sleep(10);
        }
        std::wcout<<L"Editor status: "<<editorTitle<<std::endl;
        view->removed();view->release();DestroyWindow(parent);
        CHECK(editorTitle==L"Beat Buddy restored");
#endif
        std::cout<<"PASS embedded editor startup, resize and state delivery"<<std::endl;
    }
    audio->setProcessing(false);c->setActive(false);
    control->release();audio->release();c->terminate();c->release();
    f->release();factory->release();
#ifndef __APPLE__
    FreeLibrary(dll);
#endif
    return 0;
}
