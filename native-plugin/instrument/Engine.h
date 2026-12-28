#pragma once
#include "Routes.h"
#include <sstream>
#include <memory>
#include <array>
#include "Tones.h"

struct Note {
    double start, length;
    int pitch, kind;
    double level, pan;
    int bank=-1;
};
struct Score {
    int bars = 4, enabled = 0;
    double bpm = 120;
    std::vector<Note> notes;
    std::array<Tone,6> banks;
    std::array<std::vector<float>,6> kit;
    std::vector<float> loopAudio;
    std::string mask;
    int loopBars = 0;
    double loopLeft = 0, loopRight = 0;
    bool readKit(const std::string& state, size_t pos) {
        const std::string loopPrefix = "{\"breakAudio\":\"";
        if (!state.compare(pos,loopPrefix.size(),loopPrefix)) {
            pos += loopPrefix.size();
            if (pos+2 >= state.size()) return false;
            loopBars = state[pos++]-'0';
            if ((loopBars!=1 && loopBars!=2 && loopBars!=4 && loopBars!=8) || state[pos++]!=':') return false;
            while (pos < state.size() && state[pos]!='"') {
                if (loopAudio.size()>=32000*24 || pos+4>state.size()) return false;
                int value=0;
                for(int j=0;j<4;++j) {
                    char c=state[pos++];
                    if(c>='0' && c<='9') value=value*16+c-'0';
                    else if(c>='a' && c<='f') value=value*16+c-'a'+10;
                    else return false;
                }
                loopAudio.push_back((value>=32768?value-65536:value)/32768.f);
            }
            if(loopAudio.size()<16000 || pos+2>=state.size() || state[pos+1]!=',') return false;
            ++pos; // Optional kit starts after the comma instead of an opening brace.
        }
        if (pos>=state.size()) return false;
        const std::string prefix = "{\"kit\":\"";
        if (state.compare(pos+1, prefix.size()-1, prefix, 1, prefix.size()-1)) return true; // pre-1.0 or built-in kit
        pos += prefix.size();
        for (size_t i=0; i<kit.size(); ++i) {
            char end = i+1 == kit.size() ? '"' : ':';
            while (pos < state.size() && state[pos] != end) {
                if (kit[i].size() >= 44100*3 || pos+4 > state.size()) return false;
                int value = 0;
                for(int j=0; j<4; ++j) {
                    char c=state[pos++];
                    if(c>='0' && c<='9') value=value*16+c-'0';
                    else if(c>='a' && c<='f') value=value*16+c-'a'+10;
                    else return false;
                }
                kit[i].push_back((value>=32768 ? value-65536 : value)/32768.f);
            }
            if(pos>=state.size()) return false;
            ++pos;
        }
        return true;
    }
    static int drumSlot(int p) {
        if(p==35 || p==36) return 0;
        if(p==39) return 2;
        if(p==42 || p==44) return 3;
        if(p==46 || p>=49) return 4;
        if(p==41 || p==43 || p==45 || p==47 || p==48) return 5;
        return 1;
    }
};
struct Voice {
    bool active = false, live = false;
    int pitch, kind, id;
    double age, duration, freq, left, right;
    int bank=-1;
    const Region* sample=nullptr;
    double phase=0, step=0, slide=0;
};
class Engine {
    // At block boundaries the audio thread takes the pending score and
    // returns the previous one for disposal on the UI thread.
    std::atomic<Score*> pending{nullptr}, retired{nullptr}, overflow{nullptr};
    Score* current = new Score;
    std::array<Voice,64> voices{};
    std::array<Room,6> rooms;
    std::array<int,6> previous{};
    double expected = -100, rate = 44100;
    bool wasRunning = false;
    double auditionBeat = 0;
    unsigned noise = 19;
    static constexpr double tau = 6.283185307179586;
    void clearSequence() {
        for (auto& v : voices) if (!v.live) v.active = false;
        for(auto& room:rooms)room.valid=0;
        previous.fill(-1);
    }
    void start(const Note& n, double seconds, bool live = false, int id = -1, double age = 0) {
        if (n.level <= 0) return;
        int bank=n.bank;
        if(live)for(int j=0;j<6;++j) {
            const auto& b=current->banks[j];
            if(!b.zones.empty() && bool(b.drums)==(n.kind==3)){bank=j;break;}
        }
        if(n.kind==3 && (n.pitch==42||n.pitch==44||n.pitch==46))
            for(auto& v:voices)if(v.active&&v.kind==3&&v.pitch==46)v.active=false;
        Voice* slot = &voices[0];
        for (auto& v : voices) {
            if (!v.active) { slot = &v; break; }
            if (v.age > slot->age) slot = &v;
        }
        const double angle = (n.pan + 1) * tau / 8;
        *slot = {true,live,n.pitch,n.kind,id,age,seconds,440*std::exp2((n.pitch-69)/12.0),
                 n.level*std::cos(angle), n.level*std::sin(angle)};
        if(bank>=0){
            auto& b=current->banks[bank];
            int pitch=b.drums?Score::drumSlot(n.pitch):n.pitch;
            if(b.drums&&!current->kit[pitch].empty())return;
            for(auto& z:b.zones)if(pitch>=z.lo&&pitch<=z.hi){
                slot->bank=bank;slot->sample=&z;
                slot->step=22050/rate*(b.drums?1:std::exp2((pitch-z.root)/12.));
                slot->phase=age*rate*slot->step;
                if(previous[bank]>=0 && !b.drums && b.glide>0)slot->slide=std::exp2((previous[bank]-pitch)/12.)-1;
                previous[bank]=pitch;
                rooms[bank].left=std::cos(angle);rooms[bank].right=std::sin(angle);
                slot->left=n.level;
                return;
            }
            slot->active=false;
        }
    }
    void midi(const Event& event) {
        if (event.type == Event::kNoteOnEvent && event.noteOn.velocity > 0) {
            const auto& on = event.noteOn;
            start({0,0,on.pitch,on.channel == 9 ? 3 : 0,on.velocity,0},30,true,on.noteId);
        } else if (event.type == Event::kNoteOffEvent || event.type == Event::kNoteOnEvent) {
            const int pitch = event.type == Event::kNoteOffEvent ? event.noteOff.pitch : event.noteOn.pitch;
            const int id = event.type == Event::kNoteOffEvent ? event.noteOff.noteId : event.noteOn.noteId;
            for (auto& v : voices) if (v.active && v.live && v.pitch == pitch && (id < 0 || v.id == id))
                v.duration = v.age;
        }
    }
    double render(Voice& v) {
        double t = v.age;
        v.age += 1/rate;
        if(v.sample){
            auto& b=current->banks[v.bank];
            const auto& z=*v.sample;
            if((!b.drums && t>=v.duration+b.release)||(!z.loop && v.phase>=z.data.size())){v.active=false;return 0;}
            double x=z.at(v.phase);
            if(b.detune)x=.58*x+.42*z.at(v.phase*(1+b.detune));
            v.phase+=v.step*(1+(t<b.glide?v.slide*(1-t/b.glide):0));
            return b.drums?x:x*std::min({1.,t/b.attack,(v.duration+b.release-t)/b.release})*std::exp(-b.decay*t);
        }
        if (v.kind == 3) {
            const auto& sample = current->kit[Score::drumSlot(v.pitch)];
            if (!sample.empty()) {
                double offset = t * 44100;
                if (offset >= sample.size()) { v.active=false; return 0; }
                size_t i = size_t(offset);
                double next = i+1<sample.size() ? sample[i+1] : 0;
                return sample[i] + (next-sample[i])*(offset-i);
            }
            const bool kick = v.pitch == 35 || v.pitch == 36;
            const bool hat = v.pitch == 42 || v.pitch == 44 || v.pitch == 46 || v.pitch >= 49;
            double decay = kick ? 9 : hat ? (v.pitch == 42 || v.pitch == 44 ? 65 : 12) : 18;
            if (t*decay > 7) { v.active=false; return 0; }
            noise = noise * 1664525u + 1013904223u;
            double hiss = noise / 2147483648.0 - 1;
            double x = kick ? .9*std::sin(tau*(52*t+2.7*(1-std::exp(-68*t)))) :
                hat ? .32*hiss : .48*hiss + .34*std::sin(tau*(v.pitch==45?116:186)*t);
            return x*std::exp(-t*decay);
        }
        if (t > v.duration+.055) { v.active=false; return 0; }
        double p = tau*v.freq*t;
        double env = std::min({1.0, t*170, (v.duration+.055-t)/.055});
        if (v.kind == 2) return .44*env*(std::sin(p)+.25*std::sin(p*2));
        if (v.kind == 1) return .16*env*(std::sin(p)+.5*std::sin(p*1.004))*std::exp(-.8*t);
        return .31*env*std::sin(p+1.25*std::sin(p*2.01)*std::exp(-12*t))*std::exp(-1.6*t);
    }
public:
    Routes routes;
    bool flush=false, guestReady=false;
    void sequence(const Note& n,double bpm,int offset,double elapsed=0){
        int dest=n.kind/4;
        if(dest && (dest!=17 || guestReady))
            routes.note(dest,n.pitch,n.level,n.length-elapsed,offset);
        else {
            auto local=n;local.kind%=4;
            start(local,n.length*60/bpm,false,-1,elapsed*60/bpm);
        }
    }
    std::atomic<int> tempo{0}, beat{0}, running{0}, audition{0};
    ~Engine() { delete current; delete pending.load(); delete retired.load(); delete overflow.load(); }
    void setup(double sampleRate) { rate = sampleRate; for(auto& room:rooms)room.setup(rate);reset(); }
    void reset() { flush=true; for (auto& v : voices) v.active=false; wasRunning=false; running=0; audition=0; expected=-100; }
    bool publish(const std::string& state) {
        auto score = std::make_unique<Score>();
        if (!state.empty()) {
            auto split = state.find('\n');
            if (split==std::string::npos || !score->readKit(state,split+1)) return false;
            std::istringstream input(state.substr(0,split));
            input.imbue(std::locale::classic());
            int count;
            if (!(input>>score->bars>>score->bpm>>score->enabled>>count) || score->bars<1 || score->bars>64 ||
                !(score->bpm>=40 && score->bpm<=240) || count<0 || count>49152) return false;
            for(int i=0;i<count;++i) {
                Note n{};
                if (!(input>>n.start>>n.length>>n.pitch>>n.kind>>n.level>>n.pan) ||
                    !(n.start>=0 && n.start<score->bars*4 && n.length>0 && n.length<=8 &&
                    n.pitch>=0 && n.pitch<128 && n.kind>=0 && n.kind<=503 &&
                    n.level>=0 && n.level<=2 && std::abs(n.pan)<=1)) return false;
                n.bank=n.kind/72-1;n.kind%=72;
                score->notes.push_back(n);
            }
            if (score->loopBars) {
                std::string tag;
                double gain, pan;
                if (!(input>>tag>>gain>>pan>>score->mask) || tag!="loop" || !(gain>=0 && gain<=2) ||
                    !(std::abs(pan)<=1) || score->mask.size()!=size_t(score->bars) ||
                    score->mask.find_first_not_of("01")!=std::string::npos) return false;
                score->loopLeft=gain*std::cos((pan+1)*tau/8);
                score->loopRight=gain*std::sin((pan+1)*tau/8);
            }
            std::string tag;
            if(input>>tag){
                int count;
                if(tag!="banks"||!(input>>count)||count<1||count>6)return false;
                for(int i=0;i<count;++i){
                    int index;
                    if(!(input>>index)||index<0||index>=6||!score->banks[index].load(input))return false;
                }
            }
            for(const auto& n:score->notes)if(n.bank>=0&&score->banks[n.bank].zones.empty())return false;
            std::stable_sort(score->notes.begin(),score->notes.end(),[](auto& a,auto& b){return a.start<b.start;});
        }
        delete retired.exchange(nullptr);
        delete overflow.exchange(nullptr);
        delete pending.exchange(score.release());
        return true;
    }
    template<class T> void run(ProcessData& data,T** out) {
        bool changed=false;
        if (auto* next=pending.exchange(nullptr)) {
            if(auto* older=retired.exchange(current)) overflow.store(older);
            for(auto& v:voices)if(v.sample)v.active=false;
            current=next; changed=true;
        }
        const auto* ctx=data.processContext;
        bool play=ctx && (ctx->state & ProcessContext::kPlaying);
        bool hasTempo=ctx && (ctx->state & ProcessContext::kTempoValid) && ctx->tempo>0 && ctx->tempo<1000;
        double bpm=hasTempo ? ctx->tempo : current->bpm;
        double inc=bpm/(60*rate);
        double pos=ctx ? ((ctx->state & ProcessContext::kProjectTimeMusicValid) ?
            ctx->projectTimeMusic : ctx->projectTimeSamples*inc) : 0;
        if (!std::isfinite(pos)) pos=0;
        double loop=current->bars*4;
        if(play) audition=0;
        const bool listen=audition.load()!=0;
        if(!listen) auditionBeat=0;
        else {
            pos=auditionBeat;
            auditionBeat=std::fmod(pos+inc*data.numSamples,loop);
        }
        double local=std::fmod(std::max(0.,pos),loop);
        tempo=hasTempo ? int(std::round(bpm*100)) : 0;
        beat=int(local*100);
        running=listen?2:int(play);
        bool sync=listen || (play && current->enabled && pos>=0);
        bool seek=changed || sync!=wasRunning || std::abs(pos-expected)>inc*2;
        routes.begin(data.outputEvents);
        if (seek || flush) {clearSequence();routes.expire(0,true);flush=false;}
        wasRunning=sync; expected=pos+data.numSamples*inc;
        auto& notes=current->notes;
        auto it=std::lower_bound(notes.begin(),notes.end(),local-1e-8,[](auto& n,double t){return n.start<t;});
        if (sync && seek) {
            auto prev=it;
            while(prev!=notes.begin()) {
                auto& n=*--prev;
                if (local-n.start>8) break;
                if (n.kind%4!=3 && n.start+n.length>local)
                    sequence(n,bpm,0,local-n.start);
            }
        }
        int eventIndex=0, events=data.inputEvents ? data.inputEvents->getEventCount() : 0;
        Event event{};
        auto nextEvent=[&]{return eventIndex<events && data.inputEvents->getEvent(eventIndex++,event)==kResultOk;};
        bool have=nextEvent(), audible=false;
        for(int i=0;i<data.numSamples;++i) {
            routes.expire(i);
            while(have && event.sampleOffset<=i) { midi(event); have=nextEvent(); }
            double l=0,r=0;
            if (sync) {
                if(current->loopBars && current->mask[size_t(local/4)]=='1') {
                    const auto& wav=current->loopAudio;
                    const double frame=std::fmod(local/4,current->loopBars)*wav.size()/current->loopBars;
                    const size_t j=std::min(size_t(frame),wav.size()-1);
                    const double x=wav[j]+(wav[j+1==wav.size()?0:j+1]-wav[j])*(frame-j);
                    l=x*current->loopLeft; r=x*current->loopRight;
                }
                while(it!=notes.end() && it->start<local+inc-1e-8) {
                    sequence(*it,bpm,i); ++it;
                }
                routes.tick(inc);
                local+=inc;
                if (local>=loop-1e-8) { local=std::max(0.,local-loop); it=notes.begin();if(i+1<data.numSamples)routes.expire(i+1,true);else flush=true; }
            }
            double dry[6]{};
            for(auto& v:voices) if(v.active) {
                const double x=render(v);
                if(v.bank>=0)dry[v.bank]+=x*v.left;
                else {l+=x*v.left; r+=x*v.right;}
            }
            for(int j=0;j<6;++j)if(!current->banks[j].zones.empty())rooms[j].mix(current->banks[j],dry[j],l,r);
            audible |= (l!=0 || r!=0);
            out[0][i]=T(std::tanh(l)); out[1][i]=T(std::tanh(r));
        }
        data.outputs[0].silenceFlags=audible ? 0 : 3;
    }
};
