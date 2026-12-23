# ドラム素材の生成（物理モデル風の加算合成＋部屋の響き）。録音素材は一切使わない
import numpy as np, soundfile as sf, os
from scipy.signal import butter, sosfilt, fftconvolve
SR=44100
def bp(x,lo,hi,o=2): return sosfilt(butter(o,[lo,hi],'bandpass',fs=SR,output='sos'),x)
def hp(x,f,o=2): return sosfilt(butter(o,f,'highpass',fs=SR,output='sos'),x)
def lp(x,f,o=2): return sosfilt(butter(o,f,'lowpass',fs=SR,output='sos'),x)
def ex(t,tau): return np.exp(-t/tau)
def atk(x,ms=0.4):
    n=max(1,int(ms/1000*SR)); x=x.copy(); x[:n]*=np.linspace(0,1,n); return x
def room(x,rng,wet,rt=0.16,length=0.5):
    n=int(length*SR); t=np.arange(n)/SR
    ir=lp(hp(rng.standard_normal(n),180),5500)*ex(t,rt); ir[:int(0.004*SR)]=0
    for d,a in [(0.0071,0.5),(0.0123,0.38),(0.0189,0.3),(0.0291,0.22),(0.041,0.15)]: ir[int(d*SR)]+=a
    ir/=np.sqrt(np.sum(ir**2))*1.0
    y=fftconvolve(x,ir)[:len(x)]; return x+wet*y*1.6
def finish(x,length,peak=0.85,fade=0.06):
    x=x[:int(length*SR)].copy(); x=hp(x,28,1)
    f=int(fade*SR); x[-f:]*=np.linspace(1,0,f)**2
    return x/(np.max(np.abs(x))+1e-9)*peak
def kick(r,rng):
    n=int(0.7*SR); t=np.arange(n)/SR; f0=55*(1+0.025*r)
    ph=2*np.pi*np.cumsum(f0+90*ex(t,0.020)+20*ex(t,0.08))/SR
    body=np.sin(ph)*ex(t,0.2)
    sub=np.sin(2*np.pi*f0*0.98*t)*ex(t,0.24)*0.4
    knock=np.sin(ph*2.1)*ex(t,0.045)*0.28                       # 胴鳴り
    felt=lp(rng.standard_normal(n),900)*ex(t,0.007)*0.5          # フェルトビーターの当たり
    click=atk(bp(rng.standard_normal(n),1800,5200),0.2)*ex(t,0.0022)*0.55
    x=np.tanh(1.9*(body+sub+knock))/1.05+felt+click
    return finish(room(x,rng,0.14,rt=0.2),0.5)
def snare(r,rng):
    # 参考動画のスネア: 基音≈190〜230Hz、胴鳴り(130-450Hz)と高域(1.5k以上)が同程度に太く、響き線の余韻が長め
    n=int(0.6*SR); t=np.arange(n)/SR; f0=212*(1+0.04*r)
    ratios=[1,1.593,2.136,2.296,2.653,2.918]; amps=[1,0.75,0.55,0.45,0.32,0.25]; taus=[0.06,0.045,0.036,0.03,0.025,0.022]
    head=sum(a*np.sin(2*np.pi*f0*q*(1+0.08*ex(t,0.01))*t+rng.uniform(0,6.28))*ex(t,tau) for q,a,tau in zip(ratios,amps,taus))/3.0
    shell=np.sin(2*np.pi*390*t)*ex(t,0.04)*0.2
    drive=np.abs(head); drive=lp(drive,600,1); drive/=np.max(drive)+1e-9
    wires=bp(rng.standard_normal(n),1800,12000,2)
    wires=atk(wires,0.4)*(0.55*ex(t,0.1)+0.45*drive*ex(t,0.16))
    stick=atk(bp(rng.standard_normal(n),3000,9000),0.12)*ex(t,0.002)*0.7
    x=np.tanh(1.6*(head*1.1+shell))/1.1+wires*0.9+stick
    return finish(room(x,rng,0.15,rt=0.18),0.4,fade=0.08)
def tom(r,rng):
    n=int(0.9*SR); t=np.arange(n)/SR; f0=[104,122,142][int(round(r+1))]*(1+0.01*rng.standard_normal())
    ratios=[1,1.5,1.99,2.43,2.9]; amps=[1,0.5,0.3,0.2,0.12]; taus=[0.38,0.2,0.13,0.1,0.07]
    x=sum(a*np.sin(2*np.pi*f0*q*(1+0.22*ex(t,0.03))*t+rng.uniform(0,6.28))*ex(t,tau) for q,a,tau in zip(ratios,amps,taus))/2.2
    stick=atk(bp(rng.standard_normal(n),1500,5200),0.2)*ex(t,0.003)*0.55
    buzz=bp(rng.standard_normal(n),3000,8000)*ex(t,0.1)*0.05
    x=np.tanh(1.4*x)/1.1+stick+buzz
    return finish(room(x,rng,0.18,rt=0.22),0.7)
def cym(r,rng):
    n=int(1.2*SR); t=np.arange(n)/SR; x=np.zeros(n)
    fr=np.exp(rng.uniform(np.log(380),np.log(14500),90))
    for f in fr:                                                              # 金属板の非整数倍音
        a=(1000/f)**0.25*rng.uniform(0.3,1.0); tau=np.clip(0.6*(1200/f)**0.55,0.05,0.42)
        x+=a*np.sin(2*np.pi*f*t+rng.uniform(0,6.28))*ex(t,tau)
    x/=18
    wash=atk(bp(rng.standard_normal(n),3500,14000),1.0)*(0.55*ex(t,0.11)+0.45*ex(t,0.3))*0.5
    stick=atk(bp(rng.standard_normal(n),4000,10000),0.15)*ex(t,0.004)*0.5
    y=hp(x+wash+stick,300)
    return finish(room(y,rng,0.12,rt=0.25),0.6,fade=0.2)
VO={'bass':kick,'snare':snare,'tom':tom,'cym':cym}
os.makedirs('se3raw',exist_ok=True)
for f in os.listdir('se3raw'): os.remove('se3raw/'+f)
prev=[]
for nm,fn in VO.items():
    for k in range(3):
        rng=np.random.default_rng(1000*(list(VO).index(nm)+1)+k); r=[-1,0,1][k]
        x=fn(r,rng).astype(np.float32); sf.write(f'se3raw/{nm}{k+1}.wav',x,SR,subtype='PCM_16'); prev+=[x,np.zeros(int(0.3*SR),np.float32)]
sf.write('se3_preview.wav',np.concatenate(prev),SR)
print(sorted(os.listdir('se3raw')), sum(os.path.getsize('se3raw/'+f) for f in os.listdir('se3raw')))
