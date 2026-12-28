#pragma once
#include "vst.h"
#include <array>

// Fixed-capacity block buffers. No heap traffic on the audio thread.
struct BlockEvents final : IEventList {
    std::array<Event,1024> items{};
    int count=0;
    tresult PLUGIN_API queryInterface(const TUID id,void** out) override {
        *out=same(id,IEventList_iid)||same(id,FUnknown_iid)?this:nullptr;
        return *out?kResultOk:kNoInterface;
    }
    uint32 PLUGIN_API addRef() override{return 1;}
    uint32 PLUGIN_API release() override{return 1;}
    int32 PLUGIN_API getEventCount() override{return count;}
    tresult PLUGIN_API getEvent(int32 i,Event& e) override{
        if(i<0||i>=count)return kInvalidArgument;
        e=items[i];return kResultOk;
    }
    tresult PLUGIN_API addEvent(Event& e) override{
        if(count>=int(items.size()))return kResultFalse;
        items[count++]=e;return kResultOk;
    }
};
class Routes {
    struct Held { int dest,pitch,id; double end; };
    std::array<Held,256> held{};
    int count=0,serial=0;
    double clock=0,next=0;
    IEventList* output=nullptr;
    bool send(int dest,Event& e) {
        auto list=dest==17 ? &guest : output;
        return list && list->addEvent(e)==kResultOk;
    }
public:
    BlockEvents guest;
    void begin(IEventList* out) { output=out;guest.count=0; }
    void expire(int offset,bool all=false) {
        if(!all && clock<next)return;
        next=1e30;
        for(int i=0;i<count;) {
            auto& h=held[i];
            if(all||h.end<=clock+1e-9) {
                Event e{};e.type=Event::kNoteOffEvent;e.sampleOffset=offset;
                e.noteOff.channel=(h.dest-1)%16;e.noteOff.pitch=h.pitch;e.noteOff.noteId=h.id;
                if(send(h.dest,e)) {held[i]=held[--count];continue;}
                h.end=clock;
            }
            next=std::min(next,h.end);++i;
        }
    }
    void tick(double inc){clock+=inc;}
    void note(int dest,int pitch,double velocity,double length,int offset) {
        if(count>=int(held.size())||velocity<=0||length<=0)return;
        Event e{};e.type=Event::kNoteOnEvent;e.sampleOffset=offset;
        e.noteOn.channel=(dest-1)%16;e.noteOn.pitch=pitch;
        e.noteOn.velocity=float(std::min(1.,velocity));
        serial=(serial+1)&0x3fffffff;e.noteOn.noteId=serial;
        if(send(dest,e)){
            held[count++]={dest,pitch,serial,clock+length};
            next=std::min(next,clock+length);
        }
    }
};
