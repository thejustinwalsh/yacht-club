"""Preserve A/B/C; audition two restrained variations of the preferred B voice."""
from pathlib import Path
import json, time
import numpy as np
import soundfile as sf
import torch
from kokoro import KModel, KPipeline
from huggingface_hub import hf_hub_download

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'assets/patch/voice'
manifest=json.loads((OUT/'manifest.json').read_text())
revision=manifest['modelRevision']
torch.set_num_threads(4)
def cached(name):
    return hf_hub_download('hexgrad/Kokoro-82M',name,revision=revision,local_files_only=True)
model=KModel(repo_id='hexgrad/Kokoro-82M',config=cached('config.json'),model=cached('kokoro-v1_0.pth'))
pipeline=KPipeline(lang_code='a',device='cpu',repo_id='hexgrad/Kokoro-82M',model=model)
fenrir=pipeline.load_voice(cached('voices/am_fenrir.pt'))
michael=pipeline.load_voice(cached('voices/am_michael.pt'))
# Direct factual phrasing avoids the original coaching/reassurance cadence.
text=('Here is the example. Bills are covered through payday. '
      'Three hundred and twenty dollars remain for this pay period. '
      'The savings goal is on track. '
      'The second plan has a forty dollar gap before payday. '
      'We can review the payment dates, or adjust the plan. '
      'I can show you both options.')
(OUT/'audition-calm.txt').write_text(text+'\n')
for name,pack,speed,label in [
    ('warm_calm',fenrir,.92,'am_fenrir'),
    ('warm_even',.85*fenrir+.15*michael,.94,'85% am_fenrir + 15% am_michael'),
]:
    start=time.perf_counter()
    audio=np.concatenate([r.audio.numpy() for r in pipeline(text,voice=pack,speed=speed)])
    audio*=min(1,.89/max(float(np.abs(audio).max()),1e-6))
    sf.write(OUT/f'{name}.wav',audio,24000,subtype='PCM_16')
    entry=dict(id=name,voice=label,speed=speed,file=f'{name}.wav',transcript='audition-calm.txt',seconds=len(audio)/24000,generationSeconds=round(time.perf_counter()-start,2))
    manifest['auditions']=[a for a in manifest['auditions'] if a['id']!=name]+[entry]
    print(json.dumps(entry),flush=True)
manifest['preferredBase']='warm'
manifest['selected']=None
manifest['direction']='Calm, content robot; warm happy presence, restrained pitch and emphasis, no coaching or condescension.'
(OUT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
