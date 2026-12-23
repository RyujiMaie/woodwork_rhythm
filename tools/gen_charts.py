# ドラム（カホン）の音を種類ごとに見分けて譜面を作る
import numpy as np, librosa, json, sys
src=sys.argv[1] if len(sys.argv)>1 else '../assets/mv.mp4'
OUT=sys.argv[2] if len(sys.argv)>2 else '../charts.js'
BPM=110.0; Tb=60/BPM; bounds=[0.0,120.324,218.506,340.2273]; dur=340.2273
y,sr=librosa.load(src,sr=22050,mono=True)
H,P=librosa.effects.hpss(y,margin=(1.0,4.0))           # 打楽器成分だけ取り出す
hop=64; fps=sr/hop; nfft=1024
S=np.abs(librosa.stft(P,n_fft=nfft,hop_length=hop)); f=librosa.fft_frequencies(sr=sr,n_fft=nfft)
B={'L':(40,150),'M':(150,500),'S':(1000,4000),'H':(6000,11000)}
E={k:S[(f>=a)&(f<b)].sum(0) for k,(a,b) in B.items()}
tot=S[(f>=40)&(f<11000)].sum(0)
fl=np.maximum(0,np.diff(np.log1p(tot*5),prepend=0))
pk=librosa.onset.onset_detect(onset_envelope=fl,sr=sr,hop_length=hop,delta=0.08,wait=int(0.04*fps),pre_max=3,post_max=3,pre_avg=20,post_avg=20)
ot=pk/fps; st=fl[pk]
a0,a1,b0,b1=int(0.004*fps),int(0.055*fps),int(0.045*fps),int(0.008*fps)
feat=np.zeros((len(pk),4))
for i,p in enumerate(pk):
    for j,k in enumerate('LMSH'):
        post=E[k][p+a0:p+a1+1].mean(); pre=E[k][max(0,p-b0):max(1,p-b1)].mean() if p>b0 else 0
        feat[i,j]=max(0.0,post-pre)
z=feat/np.percentile(feat,80,axis=0)                     # 各帯域を自分の基準で正規化
w=np.array([1.0,0.9,1.0,1.0]); zw=z*w
voice=np.argmax(zw,axis=1)                               # 0=バス 1=タム 2=スネア/スラップ 3=シンバル
VN=['bass','tom','snare','cym']
print('onsets',len(ot),'voices',{VN[v]:int((voice==v).sum()) for v in range(4)})
# 2番目に強い音（たつじんの同時押し用）
order=np.argsort(-zw,axis=1); second=order[:,1]; has2=(zw[np.arange(len(ot)),second]>=0.8*zw[np.arange(len(ot)),voice])&(zw[np.arange(len(ot)),second]>1.0)
loc=np.array([np.percentile(st[(ot>t-5)&(ot<t+5)],90) for t in ot]); sn=st/np.maximum(loc,1e-6)
prox=np.zeros(len(ot))
for i,t in enumerate(ot):
    wd=(ot>t-10)&(ot<t+10); zc=np.sum(st[wd]*np.exp(2j*np.pi*ot[wd]/Tb)); ph=np.angle(zc)/(2*np.pi)*Tb
    d=((t-ph+Tb/2)%Tb)-Tb/2; d8=((t-ph+Tb/4)%(Tb/2))-Tb/4
    prox[i]=2 if abs(d)<0.045 else (1 if abs(d8)<0.045 else 0)
LANE4={0:0,2:1,1:2,3:3}      # 音→レーン（4レーン）: 左から バス/スネア/タム/シンバル
LANE3={0:0,1:0,2:1,3:2}      # 3レーン: バス+タム / スネア / シンバル
def pick(score,gap_same,gap_any,target,lane_of):
    acc=[]; 
    for i in np.argsort(-score):
        if len(acc)>=target: break
        t=ot[i]; ok=True
        for j in acc:
            dt=abs(ot[j]-t)
            if dt<gap_any or (dt<gap_same and lane_of[voice[j]]==lane_of[voice[i]]): ok=False; break
        if ok: acc.append(i)
    return sorted(acc,key=lambda i:ot[i])
CFG={'easy':dict(gs=0.80,ga=0.80,n=270,vw=[1.3,1.0,1.25,0.7],bb=(0.5,0.0)),
     'normal':dict(gs=0.28,ga=0.28,n=467,vw=[1.15,1.0,1.15,0.9],bb=(0.25,0.1)),
     'hard':dict(gs=0.15,ga=0.07,n=980,vw=[1,1,1,1],bb=(0.1,0.0)),
     'expert':dict(gs=0.12,ga=0.05,n=1250,vw=[1,1,1,1],bb=(0.05,0.0))}
charts={}
for lv,c in CFG.items():
    lane_of=LANE4 if lv in('hard','expert') else (LANE3 if lv=='normal' else {0:0,1:0,2:0,3:0})
    score=sn*np.array(c['vw'])[voice]*(1+(prox==2)*c['bb'][0]+(prox==1)*c['bb'][1])
    idx=pick(score,c['gs'],c['ga'],c['n'],lane_of)
    notes=[[round(float(ot[i])-0.005,3),lane_of[int(voice[i])],int(voice[i])] for i in idx]
    if lv=='expert':
        for i in idx:
            if has2[i] and lane_of[int(second[i])]!=lane_of[int(voice[i])] and sn[i]>=np.percentile(sn[idx],60):
                notes.append([round(float(ot[i])-0.005,3),lane_of[int(second[i])],int(second[i])])
        notes.sort(key=lambda n:(n[0],n[1]))
    notes=[[max(0.0,n[0]),n[1],n[2]] for n in notes]
    charts[lv]=notes
    secs=[sum(1 for n in notes if bounds[k]<=n[0]<bounds[k+1]) for k in range(3)]
    vc=[sum(1 for n in notes if n[2]==v) for v in range(4)]
    print(lv,len(notes),round(len(notes)/dur,2),'/s',secs,'voices bass/tom/snare/cym',vc)
open(OUT,'w').write('window.CHARTS='+json.dumps(dict(bpm=BPM,offset=0.032,duration=dur,sections=bounds,charts=charts),separators=(',',':'))+';\n')
