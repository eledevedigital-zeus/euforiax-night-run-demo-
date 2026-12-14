// Calibrate against the rider's actual grip using projected gravity in screen coordinates.
const Motion=(()=>{
  let hold=0,active=false,neutral=null,last=0,steer=0,drive=0,pending=null,timer;
  function axes(beta,gamma,degrees){
    const rad=Math.PI/180,b=beta*rad,g=gamma*rad,a=degrees*rad;
    const x=Math.sin(g)*Math.cos(b),y=Math.sin(b);
    return [x*Math.cos(a)+y*Math.sin(a),y*Math.cos(a)-x*Math.sin(a)];
  }
  function scaled(v){return Math.sign(v)*Math.min(1,Math.max(0,Math.abs(v)-.045)/.24)}
  function soft(v){return v*(.55+.45*Math.abs(v))}   // más fino cerca del centro, mismo máximo
  let wasTouch=0;
  function touching(){const n=performance.now();if(n-wasTouch>60)hold=n+220;wasTouch=n}
  function sample(e){
    if(!Number.isFinite(e.beta)||!Number.isFinite(e.gamma))return;
    const point=axes(e.beta,e.gamma,screen.orientation?.angle??window.orientation??0);
    if(!neutral)neutral=point;
    // filtro por tiempo (igual en 30, 60 o 120 Hz); apenas se toca un botón se filtra más: el toque mueve el celular
    const now=performance.now(),dt=Math.min(.1,Math.max(.004,(now-last)/1000)),k=1-Math.exp(-dt*(now<hold?6:20));
    steer+=(soft(-scaled(point[0]-neutral[0]))-steer)*k;
    drive+=(-scaled(point[1]-neutral[1])-drive)*k;
    last=performance.now();if(pending){pending(true);pending=null;clearTimeout(timer)}
  }
  function stop(){window.removeEventListener('deviceorientation',sample);clearTimeout(timer);if(pending)pending(false);pending=null;active=false;neutral=null;drive=steer=0}
  async function enable(){
    stop();if(!window.isSecureContext)return 'https';
    const api=window.DeviceOrientationEvent;if(!api)return 'missing';
    try{if(typeof api.requestPermission==='function'&&await api.requestPermission()!=='granted')return 'denied'}catch{return 'denied'}
    window.addEventListener('deviceorientation',sample);
    const ok=await new Promise(resolve=>{pending=resolve;timer=setTimeout(()=>{pending=null;resolve(false)},2500)});
    if(!ok){stop();return 'missing'}active=true;return 'on';
  }
  function input(){return performance.now()-last<900?{steer,drive}:{steer:0,drive:0}}
  function recenter(){neutral=null;drive=steer=0;last=-Infinity}
  return {enable,stop,input,touching,recenter,axes,get active(){return active}};
})();
