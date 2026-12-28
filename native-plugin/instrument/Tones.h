#pragma once
#include <array>
#include <sstream>
struct Region {
    int lo,hi,root,loop;
    std::vector<float> data;
    bool load(std::istream& in){
        std::string text;
        if(!(in>>lo>>hi>>root>>loop>>text)||lo<0||hi<lo||hi>127||root<0||root>127||loop<0||
           text.empty()||text.size()%4||text.size()>1200000)return false;
        unsigned bits=0;int used=0,first=-1;
        for(char c:text){
            if(c=='=')break;
            int x=c>='A'&&c<='Z'?c-'A':c>='a'&&c<='z'?c-'a'+26:c>='0'&&c<='9'?c-'0'+52:c=='+'?62:c=='/'?63:-1;
            if(x<0)return false;
            bits=bits*64+x;used+=6;
            if(used>=8){
                used-=8;
                int byte=(bits>>used)&255;
                if(first<0)first=byte;
                else{data.push_back(int16_t(first+256*byte)/32768.f);first=-1;}
            }
        }
        return first<0 && data.size()>=16 && size_t(loop)<=data.size()-8;
    }
    double at(double p) const {
        if(p>=data.size()){
            if(!loop)return 0;
            p=loop+std::fmod(p-loop,data.size()-loop);
        }
        size_t i=size_t(p);
        if(i>=data.size())return 0;
        double next=i+1<data.size()?data[i+1]:loop?data[loop]:0.;
        return data[i]+(next-data[i])*(p-i);
    }
};
struct Tone {
    int drums=0;
    double attack,release,decay,detune,glide,space,delay,width;
    std::vector<Region> zones;
    bool load(std::istream& in){
        int n;
        if(!(in>>drums>>attack>>release>>decay>>detune>>glide>>space>>delay>>width>>n)||
           n<1||n>32||drums<0||drums>1||!zones.empty()||
           !(attack>0&&attack<=1&&release>0&&release<=2&&decay>=0&&decay<=10&&detune>=0&&detune<=.03&&
             glide>=0&&glide<=1&&space>=0&&space<=1&&delay>=0&&delay<=1&&width>=0&&width<=1))return false;
        zones.resize(n);
        for(auto& z:zones)if(!z.load(in))return false;
        return true;
    }
};
struct Room {
    std::vector<float> line;
    std::array<size_t,8> offsets{};
    size_t index=0,valid=0;
    double left=1,right=1;
    void setup(double rate){
        line.resize(size_t(rate*.5)+2);
        int i=0;
        for(auto time:{.019,.037,.061,.097,.149,.223,.32,.48})offsets[i++]=size_t(std::round(time*rate));
        index=valid=0;
    }
    void mix(const Tone& s,double dry,double& l,double& r){
        if(line.empty())return;
        double wet=0,side=0;
        for(int j=0;j<8;++j){
            const auto back=offsets[j];
            if(valid<back)break;
            const double tap=line[index>=back?index-back:index+line.size()-back]*(j==0?.34:j<6?s.space*.29:s.delay*(j==6?.54:.28));
            if(j)wet+=tap;
            side+=(j%2?-1:1)*tap;
        }
        line[index++]=float(dry);
        if(index==line.size())index=0;
        if(valid<line.size())++valid;
        l+=(dry+wet+side*s.width)*left;r+=(dry+wet-side*s.width)*right;
    }
};
