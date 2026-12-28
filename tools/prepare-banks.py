from pathlib import Path
import numpy as np, wave, json, base64
import sys
# VSCO 2 CE commit 440300901dfe9275fd84e0b7763af1f8443ae62e (CC0)
src=Path(sys.argv[1])
d=Path('build')
d.mkdir(exist_ok=True)
files={
  "Upright0": "Keys/Upright Nr1/UR1_C2_mf_RR1.wav",
  "Upright1": "Keys/Upright Nr1/UR1_G2_mf_RR1.wav",
  "Upright2": "Keys/Upright Nr1/UR1_C3_mf_RR1.wav",
  "Upright3": "Keys/Upright Nr1/UR1_G3_mf_RR1.wav",
  "Upright4": "Keys/Upright Nr1/UR1_G4_mf_RR1.wav",
  "Upright5": "Keys/Upright Nr1/UR1_C5_mf_RR1.wav",
  "Upright6": "Keys/Upright Nr1/UR1_G5_mf_RR1.wav",
  "Upright7": "Keys/Upright Nr1/UR1_C6_mf_RR1.wav",
  "Violin0": "Strings/Violin Section/susVib/VlnEns_susVib_G2_v2.wav",
  "Violin1": "Strings/Violin Section/susVib/VlnEns_susVib_B2_v2.wav",
  "Violin2": "Strings/Violin Section/susVib/VlnEns_susVib_A3_v2.wav",
  "Violin3": "Strings/Violin Section/susVib/VlnEns_susVib_G4_v2.wav",
  "Violin4": "Strings/Violin Section/susVib/VlnEns_susVib_D5_v2.wav",
  "Cello0": "Strings/Cello Section/susvib/susvib_C1_v3_1.wav",
  "Cello1": "Strings/Cello Section/susvib/susvib_B1_v3_1.wav",
  "Cello2": "Strings/Cello Section/susvib/susvib_A2_v3_1.wav",
  "Cello3": "Strings/Cello Section/susvib/susvib_G3_v3_1.wav",
  "Cello4": "Strings/Cello Section/susvib/susvib_F4_v3_1.wav",
  "Harp0": "Strings/Harp/KSHarp_B1_mf.wav",
  "Harp1": "Strings/Harp/KSHarp_C3_mf.wav",
  "Harp2": "Strings/Harp/KSHarp_B3_mf.wav",
  "Harp3": "Strings/Harp/KSHarp_C5_mf.wav",
  "Harp4": "Strings/Harp/KSHarp_B5_mf.wav",
  "Harp5": "Strings/Harp/KSHarp_B6_mf.wav",
  "Trumpet0": "Brass/Trumpet/sus/Sum_SHTrumpet_sus_F2_v3_rr1.wav",
  "Trumpet1": "Brass/Trumpet/sus/Sum_SHTrumpet_sus_C3_v3_rr1.wav",
  "Trumpet2": "Brass/Trumpet/sus/Sum_SHTrumpet_sus_G3_v3_rr1.wav",
  "Trumpet3": "Brass/Trumpet/sus/Sum_SHTrumpet_sus_F4_v3_rr1.wav",
  "Trumpet4": "Brass/Trumpet/sus/Sum_SHTrumpet_sus_C5_v3_rr1.wav",
  "Flute0": "Woodwinds/Flute/expvib/LDFlute_expvib_C3_v1_1.wav",
  "Flute1": "Woodwinds/Flute/expvib/LDFlute_expvib_A3_v1_1.wav",
  "Flute2": "Woodwinds/Flute/expvib/LDFlute_expvib_E4_v1_1.wav",
  "Flute3": "Woodwinds/Flute/expvib/LDFlute_expvib_E5_v1_1.wav",
  "Flute4": "Woodwinds/Flute/expvib/LDFlute_expvib_C6_v1_1.wav",
  "Pizzicato0": "Strings/Violin Section/Pizz/VlnEns_Pizz_G2_v2_rr1.wav",
  "Pizzicato1": "Strings/Violin Section/Pizz/VlnEns_Pizz_B2_v2_rr1.wav",
  "Pizzicato2": "Strings/Violin Section/Pizz/VlnEns_Pizz_A3_v2_rr1.wav",
  "Pizzicato3": "Strings/Violin Section/Pizz/VlnEns_Pizz_G4_v2_rr1.wav",
  "Pizzicato4": "Strings/Violin Section/Pizz/VlnEns_Pizz_D5_v2_rr1.wav",
  "Drums0": "Percussion/BDrumNewhit_v6_rr1_Sum.wav",
  "Drums1": "Percussion/Snare2-HitSN_v5_rr1_Sum.wav",
  "Drums2": "Percussion/Snare2-HitNS_v5_rr1_Sum.wav",
  "Drums3": "Percussion/susCymb1-hitstick_f_rr1.wav",
  "Drums4": "Percussion/cymbal-crash1_mf_rr1.wav",
  "Drums5": "Percussion/Conga-HitN_v3_rr1_Sum.wav"
}
def read(k):
 w=wave.open(str(src/files[k]))
 b=w.readframes(w.getnframes())
 n=w.getsampwidth()
 if n==3:
  b=np.frombuffer(b,dtype='uint8').astype('int32').reshape(-1,3)
  a=((b[:,0]<<8)|(b[:,1]<<16)|(b[:,2]<<24)).astype(float)
 else:a=np.frombuffer(b,dtype='<i'+str(n)).astype(float)
 x=a.reshape(-1,w.getnchannels()).mean(1)
 x/=np.max(np.abs(x))
 rate=w.getframerate()
 first=np.argmax(abs(x)>.035)
 x=x[max(0,first-int(.012*rate)):]
 x=x[:int(rate*2.35)]
 return x,rate
roots={'Upright':[36,43,48,55,67,72,79,84],'Harp':[35,48,59,72,83,95],'Flute':[60,69,76,88,96],'Violin':[55,59,69,79,86],'Pizzicato':[55,59,69,79,86],'Trumpet':[53,60,67,77,84],'Cello':[36,47,57,67,77],'Drums':[60]*6}
def bank(name):
 zones=[]
 for i,root in enumerate(roots[name]):
  key=name+str(i)
  x,r=read(key)
  drums=name=='Drums'
  length=[.75,.4,.32,.115,.85,.53][i] if drums else (1.45 if name=='Upright' else 1.8)
  # Windowed sinc anti-aliasing, then trim, level and fade.
  cutoff=.45*22050/r
  taps=np.sinc(2*cutoff*np.arange(-32,33))*np.hanning(65)
  x=np.convolve(x,taps/taps.sum(),'same')
  x=np.interp(np.arange(0,min(len(x),r*length),r/22050),np.arange(len(x)),x)
  x*=min((.73 if drums else .48)/max(abs(x)),.115/np.sqrt(np.mean(x*x)))
  loop=0
  if name in ['Violin','Cello','Trumpet','Flute'] and len(x)>29000:
   loop=int(len(x)*.44)
   w=np.linspace(0,1,3300)
   x[-3300:]=x[-3300:]*(1-w)+x[loop-3300:loop]*w
  else:
   n=min(len(x)//3,850 if drums else 4700)
   x[-n:]*=np.linspace(1,0,n)
  x[:64]*=np.linspace(0,1,64)
  pcm=base64.b64encode(np.rint(x*32767).astype('<i2').tobytes()).decode()
  lo=zones[-1]['hi']+1 if zones else 0
  hi=(root+roots[name][i+1])//2 if i+1<len(roots[name]) else 127
  zones.append(dict(lo=i if drums else lo,hi=i if drums else hi,root=root,loop=loop,pcm=pcm))
 return dict(id='sample',name='Concert kit' if drums else name,drums=drums,zones=zones,tone=91,space=14,release=26)
banks={n:bank(n) for n in roots}
def write(path,names):
 path.write_text(json.dumps(dict(format='BeatBuddyPack1',credit='VSCO 2 CE / Sam Gossner and Simon Dalzell / CC0',sounds=[banks[k] for k in names]),separators=(',',':')))
 print(path,path.stat().st_size)
write(Path('public/essentials.json'),['Upright','Pizzicato','Drums'])
write(d/'organic.json',['Harp','Flute','Violin','Trumpet','Cello'])
