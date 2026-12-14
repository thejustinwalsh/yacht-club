"""Local Kokoro auditions using synthetic copy only; no financial inputs."""
from pathlib import Path
import json, time
import numpy as np
import soundfile as sf
import torch
from kokoro import KModel, KPipeline
from huggingface_hub import hf_hub_download

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'assets/patch/voice';OUT.mkdir(parents=True,exist_ok=True)
torch.set_num_threads(4)
REPO='hexgrad/Kokoro-82M'
REVISION='f3ff3571791e39611d31c381e3a41a3af07b4987'
def download(filename):return hf_hub_download(repo_id=REPO,revision=REVISION,filename=filename)
model=KModel(repo_id=REPO,config=download('config.json'),model=download('kokoro-v1_0.pth'))
pipeline=KPipeline(lang_code='a',device='cpu',repo_id=REPO,model=model)
def voice_pack(name):return pipeline.load_voice(download(f'voices/{name}.pt'))
text=("Let's make this a little clearer. In this example, your bills are reserved through payday. "
      "That leaves three hundred and twenty dollars for this pay period. "
      "A little breathing room. Now, this other plan is forty dollars short. "
      "Let's check the timing, then choose one useful adjustment. One step at a time.")
(OUT/'audition.txt').write_text(text+'\n')
voices=[('steady','am_michael',.94),('warm','am_fenrir',.94),('whimsy','blend',.96)]
manifest={'engine':'Kokoro-82M','modelRevision':REVISION,'runtime':'kokoro 0.9.4 / CPU','sampleRate':24000,'syntheticDemo':True,'selected':None,'auditions':[]}
for name,voice,speed in voices:
    pack=voice_pack(voice) if voice!='blend' else .8*voice_pack('am_michael')+.2*voice_pack('am_puck')
    start=time.perf_counter()
    chunks=[r.audio.numpy() for r in pipeline(text,voice=pack,speed=speed)]
    audio=np.concatenate(chunks)
    # Preserve dynamics; only reduce levels if required to leave peak headroom.
    peak=float(np.abs(audio).max());audio*=min(1,.89/max(peak,1e-6))
    sf.write(OUT/f'{name}.wav',audio,24000,subtype='PCM_16')
    entry={'id':name,'voice':voice if voice!='blend' else '80% am_michael + 20% am_puck','speed':speed,'file':f'{name}.wav','seconds':len(audio)/24000,'generationSeconds':round(time.perf_counter()-start,2)}
    manifest['auditions'].append(entry);print(json.dumps(entry),flush=True)
(OUT/'manifest.json').write_text(json.dumps(manifest,indent=2))
