/* Lectura preventiva ESM. No altera las preguntas ni las respuestas guardadas. */
'use strict';
(() => {
  const bands=[
    {key:'favorable',label:'Favorable'},
    {key:'refuerzo',label:'Por reforzar'},
    {key:'alerta',label:'Señal de alerta'}
  ];
  const format=new Intl.NumberFormat('es-CL',{maximumFractionDigits:1});
  const normalize=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const count=x=>{
    const n=Number(x);
    return Number.isSafeInteger(n)&&n>0?n:0;
  };
  const percent=(n,base)=>base>0?n*100/base:null;
  const pctText=n=>n==null?'—':format.format(n)+' %';
  const isNoExperience=text=>/^(?:no aplica\b|no se(?: no aplica)?$|no he (?:informado|presenciado|vivido|experimentado|enfrentado)\b|no me ha (?:ocurrido|sucedido|pasado|tocado)\b)/.test(normalize(text));

  function shuffledOptions(options, seed, key) {
    let state=(Number(seed)>>>0)||0x9e3779b9;
    for(const ch of String(key??'')) state=Math.imul(state^ch.codePointAt(0),16777619)>>>0;
    state=state||0xcb1d9c3b;
    function random(){
      state^=state<<13;state^=state>>>17;state^=state<<5;
      return (state>>>0)/4294967296;
    }
    const regular=[],pinned=[];
    for(const option of options) (isNoExperience(option.label)?pinned:regular).push(option);
    for(let i=regular.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [regular[i],regular[j]]=[regular[j],regular[i]];
    }
    return regular.concat(pinned);
  }

  const originalFrequency=new Map([
    ['nunca me han solicitado continuar sin controles adicionales','never'],
    ['rara vez','occasional'],
    ['algunas veces','occasional'],
    ['frecuentemente o siempre','frequent'],
    ['no he informado una condicion insegura o no me ha ocurrido','na']
  ]);
  function frequencyOptions(question){
    const choices=Array.isArray(question.choices)?question.choices:[];
    const text=normalize(question.text);
    if(question.key!=='EMP2_03'||!text.includes('frecuencia')||!text.includes('continuar')||
        !text.includes('condicion insegura')||choices.length!==5)return null;
    const labels=choices.map(c=>normalize(c.text));
    if(new Set(labels).size!==5||labels.some(label=>!originalFrequency.has(label)))return null;
    return new Map(choices.map((c,i)=>[String(c.id),originalFrequency.get(labels[i])]));
  }
  function choiceBand(choice, frequency) {
    const freq=frequency?.get(String(choice.id));
    if(freq)return {never:'favorable',occasional:'refuerzo',frequent:'alerta',na:'na'}[freq];
    if(choice.score===null)return 'na';
    switch(String(choice.score)){
      case '5': case '4': return 'favorable';
      case '3': return 'refuerzo';
      case '2': case '1': return 'alerta';
      default: return 'unclassified';
    }
  }

  function summarize(question){
    const choices=Array.isArray(question.choices)?question.choices:[];
    const frequency=frequencyOptions(question);
    const counts={favorable:0,refuerzo:0,alerta:0,na:0,unclassified:0};
    const byChoice=new Map();
    for(const option of choices){
      const band=choiceBand(option,frequency);
      counts[band]+=count(option.n);
      byChoice.set(String(option.id),band);
    }
    const counted=Object.values(counts).reduce((a,b)=>a+b,0);
    const total=question.answered_n==null?counted:count(question.answered_n);
    const inconsistent=counted>total;
    counts.unclassified+=Math.max(0,total-counted);
    const valid=counts.favorable+counts.refuerzo+counts.alerta;
    const shares=Object.fromEntries(bands.map(({key})=>[key,inconsistent?null:percent(counts[key],valid)]));
    return {question,byChoice,counts,total,valid,shares,inconsistent,frequency:frequency?{
      any:counts.refuerzo+counts.alerta,frequent:counts.alerta
    }:null};
  }

  const steps={
    EMP2_01:['Cuándo detener o no iniciar','Revisar en la charla de turno dos casos de tareas sin controles y practicar cómo detenerlas e informar.','Pedir al equipo que explique y demuestre el primer paso ante un caso simulado.'],
    EMP2_02:['Respaldo para detener la tarea','Acordar con las jefaturas qué apoyo darán cuando alguien detenga una tarea por seguridad y comunicarlo a ambos turnos.','Conversar con los equipos si saben a quién acudir y qué respaldo pueden esperar.'],
    EMP2_03:['Respuesta de la jefatura al reporte','Revisar con Operaciones y SSMA, sin identificar a quien respondió, situaciones reportadas en las que se pidió continuar sin controles.','En una muestra de reportes, comprobar que se registró la medida de control y se verificó antes de continuar.'],
    EMP2_04:['Reporte de condiciones inseguras','Simplificar a quién informar, por qué canal y en qué momento, y practicar un reporte con el equipo.','Verificar en una muestra de reportes que quedó registrado el aviso y su recepción.'],
    EMP2_05:['Decisiones frente a la urgencia','Practicar con Operaciones cómo responder a un abastecimiento urgente que no puede iniciarse de forma segura.','Comprobar en el ejercicio que no se inicia la tarea y se acuerda una alternativa con la jefatura.'],
    EMP2_06:['Verificación antes de reanudar','Acordar con la supervisión quién verifica los controles y cómo se registra la decisión de reanudar.','Revisar ejemplos de reinicio y confirmar que la comprobación de los controles ocurrió antes de reanudar.'],
    EMP2_07:['Escalamiento sin jefatura directa','Difundir el contacto de respaldo por turno y practicar el escalamiento manteniendo detenida la tarea.','Verificar en una simulación que el equipo ubica el canal de respaldo y mantiene la tarea detenida.']
  };
  const actionFor=q=>steps[q.key]||[
    q.dimension||'Revisar con el equipo',
    'Contrastar el resultado con lo que ocurre en terreno y acordar una medida preventiva.',
    'Revisar la aplicación de la medida con el equipo en terreno.'
  ];
  const usable=m=>!m.inconsistent&&m.valid>=5;

  function suggestedPlan(summaries){
    const comparable=summaries.filter(usable);
    const cases=comparable.find(m=>m.frequency?.any>0);
    const severity=m=>m.counts.alerta>0?2:m.counts.refuerzo>0?1:0;
    const ranked=comparable.filter(m=>m!==cases&&severity(m)).sort((a,b)=>
      severity(b)-severity(a)||
      (severity(a)===2?b.shares.alerta-a.shares.alerta:b.shares.refuerzo-a.shares.refuerzo)||
      b.valid-a.valid||Number(a.question.position)-Number(b.question.position));
    const selected=(cases?[cases,...ranked]:ranked).slice(0,3);
    return {comparable:comparable.length,items:selected.map(m=>{
      const band=m===cases&&m.counts.alerta===0?'refuerzo':m.counts.alerta>0?'alerta':'refuerzo';
      const signal=m===cases
        ? m.frequency.any+' de '+m.valid+' indican que se les pidió continuar sin controles al menos alguna vez.'
        : m.counts[band]+' de '+m.valid+(band==='alerta'?' en alternativas de alerta.':' en alternativas por reforzar.');
      const [title,action,verification]=actionFor(m.question);
      return {position:m.question.position,title,signal,action,verification,band};
    })};
  }

  globalThis.ESM_SURVEY_READING=Object.freeze({
    bands, count, format, percent, pctText, shuffledOptions, summarize, suggestedPlan, actionFor
  });
})();
