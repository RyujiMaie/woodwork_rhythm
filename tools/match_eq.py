# 参考動画の各ドラムの「音色（周波数バランス）」に、生成した音を近づける（音色の形だけを使い、録音そのものは使わない）
import numpy as np, soundfile as sf, librosa, os
ref,sr=librosa.load('ref/ref.wav',sr=44100,mono=True)
REF={'bass':[14.716],'snare':[16.834,17.051,17.326,17.541,17.858,21.203,21.784,22.272],'tom':[15.272,15.641,16.109,23.455]}
edges=np.array([40*2**(i/3) for i in range(0,27)])         # 1/3オクターブ帯 40Hz〜約16k
def prof(x,t0,L=0.12):
    a=int((t0+0.003)*sr); seg=x[a:a+int(L*sr)]; seg=seg*np.hanning(len(seg))
    P=np.abs(np.fft.rfft(seg,8192))**2; f=np.fft.rfftfreq(8192,1/sr)
    return np.array([10*np.log10(P[(f>=edges[i])&(f<edges[i+1])].sum()+1e-12) for i in range(len(edges)-1)])
def mine(x): 
    seg=x[int(0.001*sr):int(0.001*sr)+int(0.12*sr)]*np.hanning(int(0.12*sr)); P=np.abs(np.fft.rfft(seg,8192))**2; f=np.fft.rfftfreq(8192,1/sr)
    return np.array([10*np.log10(P[(f>=edges[i])&(f<edges[i+1])].sum()+1e-12) for i in range(len(edges)-1)])
os.makedirs('se3',exist_ok=True)
centers=np.sqrt(edges[:-1]*edges[1:])
for nm in ['bass','snare','tom','cym']:
    for k in (1,2,3):
        x,_=sf.read(f'se3raw/{nm}{k}.wav'); x=x.astype(np.float64)
        if nm in REF:
            tgt=np.mean([prof(ref,t) for t in REF[nm]],axis=0); cur=mine(x)
            lo=(centers>=60)&(centers<9000)
            d=(tgt-tgt[lo].mean())-(cur-cur[lo].mean())
            d=np.clip(np.convolve(np.pad(d,1,mode='edge'),np.ones(3)/3,'valid'),-8,8)   # なめらかに・最大±8dB
            if nm=='tom': d[centers<250]=0                                             # タムは音程が3種類あるので低域は触らない
            if nm=='bass': d[centers<45]=0
            F=np.fft.rfft(x,len(x)*2); fr=np.fft.rfftfreq(len(x)*2,1/sr)
            g=10**(np.interp(fr,centers,d)/20); y=np.fft.irfft(F*g)[:len(x)]
            fade=int(0.06*sr); y[-fade:]*=np.linspace(1,0,fade)**2
            after=mine(y); 
            if k==1: print(nm,'log-spectral distance dB  before',round(float(np.sqrt(np.mean(((cur-cur[lo].mean())-(tgt-tgt[lo].mean()))[lo]**2))),1),'after',round(float(np.sqrt(np.mean(((after-after[lo].mean())-(tgt-tgt[lo].mean()))[lo]**2))),1))
            x=y
        x=x/(np.max(abs(x))+1e-9)*0.85
        sf.write(f'se3/{nm}{k}.wav',x.astype(np.float32),sr,subtype='PCM_16')
import librosa
for nm in ['bass','snare','tom','cym']:
    x,_=sf.read(f'se3/{nm}1.wav'); x=x.astype(np.float32)
    print(nm,'len',round(len(x)/sr,2),'centroid',int(librosa.feature.spectral_centroid(y=x,sr=sr)[0].mean()))
