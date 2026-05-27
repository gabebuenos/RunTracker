import { useState, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  SafeAreaView, StatusBar, TextInput, Modal, Alert,
  KeyboardAvoidingView, Platform, TouchableWithoutFeedback, Keyboard
} from 'react-native';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
function fmtTime(s) {
  if (!s || s < 0) return '00:00:00';
  const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), sec = Math.floor(s%60);
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}
function fmtPace(s) {
  if (!s || s <= 0 || s > 3600) return '--:--';
  return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`;
}
function spk(text) {
  Speech.stop();
  Speech.speak(text, { language: 'pt-BR', rate: 0.78, pitch: 1.0 });
}

function fmtTimeFala(s) {
  if (!s || s < 0) return 'zero';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  let parts = [];
  if (h > 0) parts.push(h === 1 ? '1 hora' : `${h} horas`);
  if (m > 0) parts.push(m === 1 ? '1 minuto' : `${m} minutos`);
  if (sec > 0 && h === 0) parts.push(sec === 1 ? '1 segundo' : `${sec} segundos`);
  return parts.join(' e ') || 'zero';
}
export default function HomeScreen() {
  const [targetSec, setTargetSec] = useState(3600);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [goalMode, setGoalMode] = useState('time');
  const [inputHour, setInputHour] = useState('1');
  const [inputMin, setInputMin] = useState('00');
  const [inputSec, setInputSec] = useState('00');
  const [inputPaceMin, setInputPaceMin] = useState('6');
  const [inputPaceSec, setInputPaceSec] = useState('00');
  const targetPaceSec = targetSec / 10;
  function alertLevel(proj) {
    if (proj <= targetSec) return 'ok';
    if (proj <= targetSec + 120) return 'warn';
    return 'danger';
  }
  const [status, setStatus] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [distM, setDistM] = useState(0);
  const [curPace, setCurPace] = useState(null);
  const [avgPace, setAvgPace] = useState(null);
  const [proj, setProj] = useState(null);
  const [kmAlert, setKmAlert] = useState(null);
  const [lastKm, setLastKm] = useState(0);
  const [gps, setGps] = useState('off');
  const [voiceMode, setVoiceMode] = useState(false);
  const statusRef = useRef('idle');
  const startRef = useRef(null);
  const pausedRef = useRef(0);
  const pauseStartRef = useRef(null);
  const timerRef = useRef(null);
  const locSubRef = useRef(null);
  const lastPosRef = useRef(null);
  const distRef = useRef(0);
  const paceWin = useRef([]);
  const lastKmRef = useRef(0);
  const elapsedRef = useRef(0);
  const targetSecRef = useRef(3600);

  const tick = useCallback(() => {
    const e = Math.floor((Date.now() - startRef.current - pausedRef.current) / 1000);
    elapsedRef.current = e;
    setElapsed(e);
    const km = distRef.current / 1000;
    if (km > 0.05 && e > 0) { setAvgPace(e / km); setProj((e / km) * 10); }
  }, []);

  const handleLoc = useCallback((loc) => {
    const { latitude, longitude, accuracy } = loc.coords;
    if (accuracy > 60) return;
    setGps('ok');
    if (!lastPosRef.current) { lastPosRef.current = { lat: latitude, lon: longitude, time: Date.now() }; return; }
    const d = haversine(lastPosRef.current.lat, lastPosRef.current.lon, latitude, longitude);
    const dt = (Date.now() - lastPosRef.current.time) / 1000;
    if (d > 1 && d < 150 && dt > 0) {
      distRef.current += d;
      setDistM(distRef.current);
      const ip = dt / (d / 1000);
      if (ip > 60 && ip < 1800) {
        paceWin.current.push(ip);
        if (paceWin.current.length > 8) paceWin.current.shift();
        setCurPace(paceWin.current.reduce((a,b) => a+b, 0) / paceWin.current.length);
      }
      const km = distRef.current / 1000;
      const ckm = Math.floor(km);
      if (ckm > lastKmRef.current && ckm >= 1 && ckm <= 10) {
        lastKmRef.current = ckm; setLastKm(ckm);
        const avg = elapsedRef.current / km;
        const p = avg * 10;
        const ts = targetSecRef.current;
        const lv = p <= ts ? 'ok' : p <= ts + 120 ? 'warn' : 'danger';
        setKmAlert({ km: ckm, level: lv, proj: p, avg });
        const pm = Math.floor(p/60), ps = Math.floor(p%60);
        const gm = Math.floor(ts/60);
        if (lv === 'ok') spk(`${ckm} quilômetros... Está bem! Continue assim... Projeção de ${fmtTimeFala(p)}... Meta é ${fmtTimeFala(ts)}.`);
        else if (lv === 'warn') spk(`${ckm} quilômetros... Precisa melhorar! Projeção de ${fmtTimeFala(p)}... Acelere um pouco!`);
        else spk(`${ckm} quilômetros... Acelera! Você está muito lento... Projeção de ${fmtTimeFala(p)}... Força total!`);
      }
    }
    lastPosRef.current = { lat: latitude, lon: longitude, time: Date.now() };
  }, []);

  const startRun = async () => {
    const { status: ps } = await Location.requestForegroundPermissionsAsync();
    if (ps !== 'granted') { Alert.alert('GPS negado', 'Ative a localização nas configurações.'); return; }
    await activateKeepAwakeAsync();
    startRef.current = Date.now(); pausedRef.current = 0; distRef.current = 0;
    lastPosRef.current = null; paceWin.current = []; lastKmRef.current = 0; elapsedRef.current = 0;
    statusRef.current = 'running';
    setStatus('running'); setElapsed(0); setDistM(0);
    setCurPace(null); setAvgPace(null); setProj(null); setLastKm(0); setKmAlert(null); setGps('searching');
    timerRef.current = setInterval(tick, 1000);
    locSubRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 2 }, handleLoc);
    const gm = Math.floor(targetSecRef.current/60);
    spk(`Corrida iniciada!... Objetivo... 10 quilômetros em ${fmtTimeFala(targetSecRef.current)}... Boa sorte!`);
  };
  const pauseRun = () => {
    clearInterval(timerRef.current); pauseStartRef.current = Date.now();
    statusRef.current = 'paused'; setStatus('paused'); spk('Corrida pausada.');
  };
  const resumeRun = () => {
    pausedRef.current += Date.now() - pauseStartRef.current;
    timerRef.current = setInterval(tick, 1000); statusRef.current = 'running';
    setStatus('running'); spk('Retomando!... Vai com tudo!');
  };
  const stopRun = () => {
    clearInterval(timerRef.current);
    if (locSubRef.current) locSubRef.current.remove();
    deactivateKeepAwake(); statusRef.current = 'finished'; setStatus('finished'); setGps('off');
    const km = distRef.current / 1000;
    const avg = km > 0 ? elapsedRef.current / km : 0;
    spk(`Corrida encerrada!... ${km.toFixed(2)} quilômetros... em ${fmtTimeFala(elapsedRef.current)}... Pace médio... ${fmtTimeFala(avg)}... Parabéns!`);
  };
  const reset = () => {
    statusRef.current = 'idle'; setStatus('idle'); setElapsed(0); setDistM(0);
    setCurPace(null); setAvgPace(null); setProj(null); setLastKm(0); setKmAlert(null); setGps('off');
  };
  const voiceCommand = (cmd) => {
    const cur = statusRef.current;
    if (cmd==='start'&&cur==='idle') startRun();
    else if (cmd==='pause'&&cur==='running') pauseRun();
    else if (cmd==='resume'&&cur==='paused') resumeRun();
    else if (cmd==='stop'&&(cur==='running'||cur==='paused')) stopRun();
    else if (cmd==='reset'&&cur==='finished') reset();
    else spk('Comando não disponível agora.');
  };
  const openGoalModal = () => {
    const h=Math.floor(targetSec/3600), m=Math.floor((targetSec%3600)/60), sc=targetSec%60;
    setInputHour(String(h)); setInputMin(String(m).padStart(2,'0')); setInputSec(String(sc).padStart(2,'0'));
    setInputPaceMin(String(Math.floor(targetPaceSec/60))); setInputPaceSec(String(Math.floor(targetPaceSec%60)).padStart(2,'0'));
    setGoalMode('time'); setShowGoalModal(true);
  };
  const saveGoal = () => {
    Keyboard.dismiss();
    let total = 0;
    if (goalMode==='time') { total = (parseInt(inputHour)||0)*3600+(parseInt(inputMin)||0)*60+(parseInt(inputSec)||0); }
    else { total = ((parseInt(inputPaceMin)||0)*60+(parseInt(inputPaceSec)||0))*10; }
    if (total < 300 || total > 14400) { Alert.alert('Meta inválida','Entre 5 minutos e 4 horas.'); return; }
    setTargetSec(total); targetSecRef.current = total; setShowGoalModal(false);
    const gm=Math.floor(total/60),gs=total%60,pm=Math.floor((total/10)/60),ps=Math.floor((total/10)%60);
    spk(`Meta salva!... ${fmtTimeFala(total)} para 10 quilômetros... Pace alvo... ${fmtTimeFala(total/10)} por quilômetro.`);
  };

  const km = distM / 1000;
  const lv = proj ? alertLevel(proj) : null;
  const projColor = lv==='ok'?'#2ecc71':lv==='warn'?'#f39c12':lv==='danger'?'#e74c3c':'#555';
  const paceColor = curPace?(curPace<=targetPaceSec+30?'#2ecc71':curPace<=targetPaceSec+90?'#f39c12':'#e74c3c'):'#555';
  const alertCfg = {
    ok:{bg:'#0d2d1a',border:'#2ecc71',color:'#2ecc71',label:'ESTÁ BEM! 👍'},
    warn:{bg:'#2d2200',border:'#f39c12',color:'#f39c12',label:'PRECISA MELHORAR ⚠️'},
    danger:{bg:'#2d0a0a',border:'#e74c3c',color:'#e74c3c',label:'ACELERA! 🔴'},
  };
  const ac = kmAlert ? alertCfg[kmAlert.level] : null;
  const previewTotal = goalMode==='time'
    ? (parseInt(inputHour||0)*3600+parseInt(inputMin||0)*60+parseInt(inputSec||0))
    : (parseInt(inputPaceMin||0)*60+parseInt(inputPaceSec||0))*10;

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
      <ScrollView contentContainerStyle={s.container} keyboardShouldPersistTaps="handled">
        <View style={s.header}>
          <Text style={s.title}>RUNNING TRACKER</Text>
          <View style={[s.badge,status==='running'?s.badgeRun:status==='paused'?s.badgePause:s.badgeIdle]}>
            <Text style={s.badgeTxt}>{status==='running'?'CORRENDO':status==='paused'?'PAUSADO':status==='finished'?'FINALIZADO':'PARADO'}</Text>
          </View>
        </View>
        <View style={s.topRow}>
          <View style={s.row}>
            <View style={[s.dot,gps==='ok'?s.dotGreen:gps==='searching'?s.dotAmber:s.dotGray]}/>
            <Text style={s.small}>{gps==='ok'?'GPS ATIVO':gps==='searching'?'BUSCANDO...':'GPS OFF'}</Text>
          </View>
          <TouchableOpacity style={[s.voiceToggle,voiceMode&&s.voiceToggleOn]} onPress={()=>setVoiceMode(v=>!v)}>
            <Text style={[s.voiceToggleTxt,voiceMode&&{color:'#2ecc71'}]}>{voiceMode?'🎤 VOZ ON':'🎤 VOZ OFF'}</Text>
          </TouchableOpacity>
        </View>
        <View style={s.timerBlock}>
          <Text style={s.timer}>{fmtTime(elapsed)}</Text>
          <Text style={s.small}>TEMPO DE CORRIDA</Text>
        </View>
        <View style={s.grid}>
          <View style={s.card}><Text style={s.val}>{km.toFixed(2)}</Text><Text style={s.lbl}>KM PERCORRIDOS</Text></View>
          <View style={s.card}><Text style={[s.val,{color:paceColor}]}>{fmtPace(curPace)}</Text><Text style={s.lbl}>PACE ATUAL /KM</Text></View>
          <View style={s.card}><Text style={s.val}>{fmtPace(avgPace)}</Text><Text style={s.lbl}>PACE MÉDIO /KM</Text></View>
          <View style={s.card}><Text style={[s.val,{color:projColor}]}>{proj?fmtTime(Math.round(proj)):'--:--:--'}</Text><Text style={s.lbl}>PROJEÇÃO 10KM</Text></View>
        </View>
        <TouchableOpacity style={s.target} onPress={openGoalModal} activeOpacity={0.7}>
          <View><Text style={s.small}>META 10KM  ✏️ toque para editar</Text><Text style={s.targetVal}>{fmtTime(targetSec)}</Text></View>
          <View style={{alignItems:'flex-end'}}><Text style={s.small}>PACE ALVO</Text><Text style={s.targetVal}>{fmtPace(targetPaceSec)} /km</Text></View>
        </TouchableOpacity>
        <View style={[s.alertBox,ac?{backgroundColor:ac.bg,borderColor:ac.border}:{backgroundColor:'#111',borderColor:'#222'}]}>
          <Text style={[s.alertTxt,ac?{color:ac.color}:{color:'#333'}]}>{ac?ac.label:status==='idle'?'INICIE A CORRIDA':'EM CORRIDA...'}</Text>
          <Text style={s.alertSub}>{ac?`${ac.km}km · projeção ${fmtTime(Math.round(ac.proj))} · pace ${fmtPace(ac.avg)}/km`:'aviso de voz a cada km completado'}</Text>
        </View>
        <View style={s.dots}>
          {Array.from({length:10},(_,i)=>{
            const n=i+1,done=n<=lastKm,active=!done&&n===Math.floor(km)+(km>0&&km<10?1:0);
            return (<View key={n} style={[s.kmDot,done&&s.kmDone,active&&s.kmActive]}><Text style={[s.kmTxt,done&&s.kmTxtDone,active&&s.kmTxtActive]}>{n}</Text></View>);
          })}
        </View>
        {!voiceMode&&(
          <View style={s.btnRow}>
            {status==='idle'&&<TouchableOpacity style={[s.btn,s.btnGreen]} onPress={startRun} activeOpacity={0.8}><Text style={s.btnTxtDark}>▶  INICIAR</Text></TouchableOpacity>}
            {status==='running'&&<><TouchableOpacity style={[s.btn,s.btnAmber,{flex:0.5}]} onPress={pauseRun} activeOpacity={0.8}><Text style={s.btnTxtDark}>⏸ PAUSA</Text></TouchableOpacity><TouchableOpacity style={[s.btn,s.btnRed]} onPress={stopRun} activeOpacity={0.8}><Text style={s.btnTxtLight}>⏹ PARAR</Text></TouchableOpacity></>}
            {status==='paused'&&<><TouchableOpacity style={[s.btn,s.btnGreen]} onPress={resumeRun} activeOpacity={0.8}><Text style={s.btnTxtDark}>▶ RETOMAR</Text></TouchableOpacity><TouchableOpacity style={[s.btn,s.btnRed]} onPress={stopRun} activeOpacity={0.8}><Text style={s.btnTxtLight}>⏹ PARAR</Text></TouchableOpacity></>}
            {status==='finished'&&<TouchableOpacity style={[s.btn,s.btnGreen]} onPress={reset} activeOpacity={0.8}><Text style={s.btnTxtDark}>↺ NOVA CORRIDA</Text></TouchableOpacity>}
          </View>
        )}
        {voiceMode&&(
          <View style={s.voicePanel}>
            <Text style={s.voicePanelTitle}>🎤 MODO VOZ — TOQUE PARA COMANDAR</Text>
            <View style={s.btnRow}>
              {status==='idle'&&<TouchableOpacity style={[s.btn,s.btnGreen]} onPress={()=>voiceCommand('start')} activeOpacity={0.8}><Text style={s.btnTxtDark}>▶ INICIAR</Text></TouchableOpacity>}
              {status==='running'&&<><TouchableOpacity style={[s.btn,s.btnAmber,{flex:0.6}]} onPress={()=>voiceCommand('pause')} activeOpacity={0.8}><Text style={s.btnTxtDark}>⏸ PAUSAR</Text></TouchableOpacity><TouchableOpacity style={[s.btn,s.btnRed]} onPress={()=>voiceCommand('stop')} activeOpacity={0.8}><Text style={s.btnTxtLight}>⏹ PARAR</Text></TouchableOpacity></>}
              {status==='paused'&&<><TouchableOpacity style={[s.btn,s.btnGreen]} onPress={()=>voiceCommand('resume')} activeOpacity={0.8}><Text style={s.btnTxtDark}>▶ RETOMAR</Text></TouchableOpacity><TouchableOpacity style={[s.btn,s.btnRed]} onPress={()=>voiceCommand('stop')} activeOpacity={0.8}><Text style={s.btnTxtLight}>⏹ PARAR</Text></TouchableOpacity></>}
              {status==='finished'&&<TouchableOpacity style={[s.btn,s.btnGreen]} onPress={()=>voiceCommand('reset')} activeOpacity={0.8}><Text style={s.btnTxtDark}>↺ NOVA CORRIDA</Text></TouchableOpacity>}
            </View>
            <Text style={s.voicePanelSub}>A voz confirma cada ação automaticamente</Text>
          </View>
        )}
      </ScrollView>

      <Modal visible={showGoalModal} transparent animationType="slide" onRequestClose={()=>setShowGoalModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':'height'} style={{flex:1}}>
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={s.modalOverlay}>
              <TouchableWithoutFeedback>
                <View style={s.modalBox}>
                  <Text style={s.modalTitle}>✏️ EDITAR META 10KM</Text>
                  <View style={s.tabs}>
                    <TouchableOpacity style={[s.tab,goalMode==='time'&&s.tabActive]} onPress={()=>setGoalMode('time')}><Text style={[s.tabTxt,goalMode==='time'&&s.tabTxtActive]}>POR TEMPO</Text></TouchableOpacity>
                    <TouchableOpacity style={[s.tab,goalMode==='pace'&&s.tabActive]} onPress={()=>setGoalMode('pace')}><Text style={[s.tabTxt,goalMode==='pace'&&s.tabTxtActive]}>POR PACE</Text></TouchableOpacity>
                  </View>
                  {goalMode==='time'&&(
                    <>
                      <Text style={s.modalSub}>Tempo total para completar 10km</Text>
                      <View style={s.modalRow}>
                        <View style={s.modalField}><TextInput style={s.modalInput} value={inputHour} onChangeText={setInputHour} keyboardType="numeric" maxLength={1} selectTextOnFocus /><Text style={s.modalFieldLabel}>horas</Text></View>
                        <Text style={s.modalColon}>:</Text>
                        <View style={s.modalField}><TextInput style={s.modalInput} value={inputMin} onChangeText={setInputMin} keyboardType="numeric" maxLength={2} selectTextOnFocus /><Text style={s.modalFieldLabel}>min</Text></View>
                        <Text style={s.modalColon}>:</Text>
                        <View style={s.modalField}><TextInput style={s.modalInput} value={inputSec} onChangeText={setInputSec} keyboardType="numeric" maxLength={2} selectTextOnFocus /><Text style={s.modalFieldLabel}>seg</Text></View>
                      </View>
                    </>
                  )}
                  {goalMode==='pace'&&(
                    <>
                      <Text style={s.modalSub}>Pace alvo por quilômetro</Text>
                      <View style={s.modalRow}>
                        <View style={s.modalField}><TextInput style={s.modalInput} value={inputPaceMin} onChangeText={setInputPaceMin} keyboardType="numeric" maxLength={2} selectTextOnFocus /><Text style={s.modalFieldLabel}>min</Text></View>
                        <Text style={s.modalColon}>:</Text>
                        <View style={s.modalField}><TextInput style={s.modalInput} value={inputPaceSec} onChangeText={setInputPaceSec} keyboardType="numeric" maxLength={2} selectTextOnFocus /><Text style={s.modalFieldLabel}>seg</Text></View>
                      </View>
                    </>
                  )}
                  <View style={s.previewBox}>
                    <Text style={s.previewTxt}>Tempo 10km: <Text style={{color:'#2ecc71'}}>{fmtTime(previewTotal)}</Text></Text>
                    <Text style={s.previewTxt}>Pace alvo: <Text style={{color:'#2ecc71'}}>{fmtPace(previewTotal/10)} /km</Text></Text>
                  </View>
                  <TouchableOpacity style={[s.btn,s.btnGreen]} onPress={saveGoal} activeOpacity={0.8}>
                    <Text style={s.btnTxtDark}>✓  SALVAR META</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={()=>setShowGoalModal(false)} style={{marginTop:14,alignItems:'center'}}>
                    <Text style={{color:'#444',letterSpacing:1,fontSize:12}}>cancelar</Text>
                  </TouchableOpacity>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:{flex:1,backgroundColor:'#0a0a0a'},
  container:{padding:16,paddingBottom:40},
  header:{alignItems:'center',paddingBottom:12,borderBottomWidth:0.5,borderBottomColor:'#222',marginBottom:10},
  title:{fontSize:11,letterSpacing:4,color:'#555'},
  badge:{marginTop:6,paddingVertical:3,paddingHorizontal:14,borderRadius:20,borderWidth:0.5},
  badgeTxt:{fontSize:11,letterSpacing:2,color:'#aaa'},
  badgeIdle:{backgroundColor:'#1a1a1a',borderColor:'#333'},
  badgeRun:{backgroundColor:'#0d2d1a',borderColor:'#2ecc71'},
  badgePause:{backgroundColor:'#2d1a00',borderColor:'#f39c12'},
  topRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:8},
  row:{flexDirection:'row',alignItems:'center',gap:6},
  dot:{width:7,height:7,borderRadius:4},
  dotGray:{backgroundColor:'#333'},dotGreen:{backgroundColor:'#2ecc71'},dotAmber:{backgroundColor:'#f39c12'},
  small:{fontSize:10,color:'#444',letterSpacing:2},
  voiceToggle:{paddingVertical:5,paddingHorizontal:12,borderRadius:20,borderWidth:0.5,borderColor:'#333',backgroundColor:'#1a1a1a'},
  voiceToggleOn:{borderColor:'#2ecc71',backgroundColor:'#0d2d1a'},
  voiceToggleTxt:{fontSize:11,color:'#555',letterSpacing:1},
  timerBlock:{alignItems:'center',paddingVertical:16},
  timer:{fontSize:54,fontWeight:'700',color:'#fff',letterSpacing:-2},
  grid:{flexDirection:'row',flexWrap:'wrap',gap:10,marginBottom:12},
  card:{flex:1,minWidth:'45%',backgroundColor:'#111',borderWidth:0.5,borderColor:'#222',borderRadius:12,padding:14,alignItems:'center'},
  val:{fontSize:26,fontWeight:'700',color:'#fff',letterSpacing:-1},
  lbl:{fontSize:9,color:'#444',letterSpacing:1.5,marginTop:4,textAlign:'center'},
  target:{flexDirection:'row',justifyContent:'space-between',backgroundColor:'#111',borderWidth:1,borderColor:'#2ecc71',borderRadius:12,padding:14,marginBottom:12},
  targetVal:{fontSize:18,fontWeight:'700',color:'#2ecc71',marginTop:2},
  alertBox:{borderRadius:12,padding:14,marginBottom:12,alignItems:'center',minHeight:64,justifyContent:'center',borderWidth:1},
  alertTxt:{fontSize:15,fontWeight:'700',letterSpacing:1},
  alertSub:{fontSize:11,color:'#555',marginTop:4,textAlign:'center'},
  dots:{flexDirection:'row',justifyContent:'center',flexWrap:'wrap',gap:6,marginBottom:14},
  kmDot:{width:28,height:28,borderRadius:14,borderWidth:0.5,borderColor:'#333',backgroundColor:'#111',alignItems:'center',justifyContent:'center'},
  kmDone:{backgroundColor:'#0d2d1a',borderColor:'#2ecc71'},
  kmActive:{backgroundColor:'#2d2200',borderColor:'#f39c12'},
  kmTxt:{fontSize:10,color:'#333',fontWeight:'700'},
  kmTxtDone:{color:'#2ecc71'},kmTxtActive:{color:'#f39c12'},
  btnRow:{flexDirection:'row',gap:10,marginBottom:10},
  btn:{flex:1,paddingVertical:18,borderRadius:14,alignItems:'center',justifyContent:'center'},
  btnGreen:{backgroundColor:'#2ecc71'},btnRed:{backgroundColor:'#e74c3c'},btnAmber:{backgroundColor:'#f39c12'},
  btnTxtDark:{fontSize:13,fontWeight:'700',letterSpacing:2,color:'#000'},
  btnTxtLight:{fontSize:13,fontWeight:'700',letterSpacing:2,color:'#fff'},
  voicePanel:{backgroundColor:'#0d1a0d',borderWidth:1,borderColor:'#2ecc71',borderRadius:14,padding:14,marginBottom:10},
  voicePanelTitle:{fontSize:10,color:'#2ecc71',letterSpacing:2,textAlign:'center',marginBottom:12},
  voicePanelSub:{fontSize:10,color:'#444',textAlign:'center',marginTop:8,letterSpacing:1},
  modalOverlay:{flex:1,backgroundColor:'rgba(0,0,0,0.85)',justifyContent:'flex-end'},
  modalBox:{backgroundColor:'#111',borderTopLeftRadius:24,borderTopRightRadius:24,padding:24,borderTopWidth:1,borderColor:'#2ecc71'},
  modalTitle:{fontSize:13,letterSpacing:3,color:'#aaa',textAlign:'center',marginBottom:14},
  modalSub:{fontSize:11,color:'#444',textAlign:'center',marginBottom:16,letterSpacing:1},
  tabs:{flexDirection:'row',gap:8,marginBottom:16},
  tab:{flex:1,paddingVertical:10,borderRadius:10,borderWidth:0.5,borderColor:'#333',backgroundColor:'#1a1a1a',alignItems:'center'},
  tabActive:{borderColor:'#2ecc71',backgroundColor:'#0d2d1a'},
  tabTxt:{fontSize:11,color:'#444',letterSpacing:2,fontWeight:'700'},
  tabTxtActive:{color:'#2ecc71'},
  modalRow:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,marginBottom:14},
  modalField:{alignItems:'center'},
  modalInput:{backgroundColor:'#1a1a1a',borderWidth:0.5,borderColor:'#444',borderRadius:10,padding:10,fontSize:30,fontWeight:'700',color:'#fff',textAlign:'center',width:76},
  modalFieldLabel:{fontSize:10,color:'#444',marginTop:4,letterSpacing:2},
  modalColon:{fontSize:28,fontWeight:'700',color:'#444',marginBottom:16},
  previewBox:{backgroundColor:'#0d2d1a',borderRadius:10,padding:12,marginBottom:16,gap:4},
  previewTxt:{fontSize:12,color:'#aaa',textAlign:'center',letterSpacing:1},
});