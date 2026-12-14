import steadyUrl from '../../assets/patch/voice/steady.wav?url';
import warmUrl from '../../assets/patch/voice/warm.wav?url';
import whimsyUrl from '../../assets/patch/voice/whimsy.wav?url';
import calmUrl from '../../assets/patch/voice/warm_calm.wav?url';
import evenUrl from '../../assets/patch/voice/warm_even.wav?url';
import calmTranscript from '../../assets/patch/voice/audition-calm.txt?raw';
import transcript from '../../assets/patch/voice/audition.txt?raw';

export function mountVoiceAudition(){
  const audio=document.querySelector('#voice-audio');
  const status=document.querySelector('#voice-status');
  const options={steady:steadyUrl,warm:warmUrl,whimsy:whimsyUrl,warm_calm:calmUrl,warm_even:evenUrl};
  audio.src=calmUrl;
  document.querySelector('#voice-take').value='warm_calm';
  document.querySelector('#voice-transcript').textContent=calmTranscript;
  document.querySelector('#voice-take').onchange=e=>{
    audio.pause();audio.src=options[e.target.value];audio.load();
    document.querySelector('#voice-transcript').textContent=e.target.value.startsWith('warm_')?calmTranscript:transcript;
    status.textContent='Ready. Press play to audition.';
  };
  audio.onplay=()=>status.textContent='Playing synthetic example · local audio';
  audio.onpause=()=>status.textContent=audio.ended?'Audition complete.':'Paused.';
  audio.onended=()=>status.textContent='Audition complete.';
  audio.onerror=()=>status.textContent='Audio unavailable. Reload the preview to try again.';
  document.querySelector('#voice-stop').onclick=()=>{audio.pause();audio.currentTime=0;status.textContent='Stopped.';};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)audio.pause();});
}
