import numpy as np, librosa, json, re, sys
src='/mnt/user-data/uploads/YES.wav'
C=json.loads(re.search(r'=(\{.*\});',open('art/charts.js').read(),re.S).group(1))   # v2の時刻（検証済み）を使う
y,sr=librosa.load(src,sr=22050,mono=True)
H,_=librosa.effects.hpss(y,margin=2.0)
nfft=4096; hop=256
S=np.abs(librosa.stft(H,n_fft=nfft,hop_length=hop)); f=librosa.fft_frequencies(sr=sr,n_fft=nfft)
band=(f>=110)&(f<=1400); fb=f[band]; Sb=S[band]
def pitch(t):
    a=int((t+0.015)*sr/hop); b=a+int(0.09*sr/hop)+1
    spec=Sb[:,a:b].mean(1)
    # 倍音に引っ張られないよう、強いピークのうち最も低い成分を優先
    k=np.argmax(spec); pk=spec.max(); 
    cand=[i for i in range(1,len(spec)-1) if spec[i]>=spec[i-1] and spec[i]>=spec[i+1] and spec[i]>0.5*pk]
    i=cand[0] if cand else k
    return 12*np.log2(fb[i]/440)
def assign(times,n):
    P=np.array([pitch(t) for t in times]); L=[]; W=7
    for i in range(len(times)):
        lo=max(0,i-W); hi=min(len(P),i+W+1); win=np.sort(P[lo:hi])
        r=(np.searchsorted(win,P[i],side='left')+np.searchsorted(win,P[i],side='right'))/2/len(win)
        L.append(min(n-1,int(r*n)))
    # 手の動きの整理：同じレーンの連打は3回まで。ジャンプは最大2レーン。
    out=[]; run=0
    for i,l in enumerate(L):
        if out:
            if abs(l-out[-1])>2: l=out[-1]+(2 if l>out[-1] else -2)
            if l==out[-1] and run>=3:
                l=l+1 if l<n-1 and (i%2==0 or l==0) else l-1
        run=run+1 if out and l==out[-1] else 1
        out.append(l)
    return out
res={}
for lv,n in (('normal',3),('hard',4),('expert',4)):
    notes=C['charts'][lv]
    if lv=='expert':
        # 単音と和音を分離
        ts=sorted(set(round(x[0],3) for x in notes)); L=assign(ts,4); m=dict(zip(ts,L))
        cnt={}
        for x in notes: cnt[round(x[0],3)]=cnt.get(round(x[0],3),0)+1
        new=[]
        for t in ts:
            new.append([t,m[t]])
            if cnt[t]>1: new.append([t,(m[t]+2)%4])
        res[lv]=new
    else:
        res[lv]=[[n[0],l] for n,l in zip(notes,assign([n[0] for n in notes],n))]
    ls=np.array([x[1] for x in res[lv]]); d=np.abs(np.diff(ls))
    print(lv,'lane share',np.round(np.bincount(ls)/len(ls),2),'jump>=3:',int((d>=3).sum()),'same-lane repeats:',int((d==0).sum()),'/',len(d))
res['easy']=C['charts']['easy']
C['charts']=res
open('art/charts_v4.js','w').write('window.CHARTS='+json.dumps(C,separators=(',',':'))+';\n')
