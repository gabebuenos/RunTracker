import { useState, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, SafeAreaView, StatusBar } from 'react-native';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const TARGET_SEC = 3600;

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

function alertLevel(proj) {
  if (proj <= TARGET_SEC) return 'ok';
  if (proj <= TARGET_SEC + 120) return 'warn';
  return 'danger';
}

function speak(text) {
  Speech.stop();
  Speech.speak(text, { language: 'pt-BR', rate: 0.9 });
}

export default function App() {
  const [status, setStatus] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [distM, setDistM] = useState(0);
  const [curPace, setCurPace] = useState(null);
  const [avgPace, setAvgPace] = useState(null);
  const [proj, setProj] = useState(null);
  const [kmAlert, setKmAlert] = useState(null);
  const [lastKm, setLastKm] = useState(0);
  const [gps, setGps] = useState('off');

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

  const tick = useCallback(() => {
    const e = Math.floor((Date.now() - startRef.current - pausedRef.current) / 1000);
    elapsedRef.current = e;
    setElapsed(e);
    const km = distRef.current / 1000;
    if (km > 0.05 && e > 0) {
      setAvgPace(e / km);
      setProj((e / km) * 10);
    }
  }, []);

  const handleLoc = useCallback((loc) => {
    const { latitude, longitude, accuracy } = loc.coords;
    if (accuracy > 60) return;
    setGps('ok');
    if (!lastPosRef.current) {
      lastPosRef.current = { lat: latitude, lon: longitude, time: Date.now() };
      return;
    }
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
        lastKmRef.current = ckm;
        setLastKm(ckm);
        const avg = elapsedRef.current / km;
        const p = avg * 10;
        const lv = alertLevel(p);
        setKmAlert({ km: ckm, level: lv, proj: p, avg });
        const pm = Math.floor(p/60), ps = Math.floor(p%60);
        if (lv === 'ok')
          speak(`${ckm} quilômetros! Está bem! Continue assim. Projeção ${pm} minutos e ${ps} segundos.`);
        else if (lv === 'warn')
          speak(`${ckm} quilômetros! Precisa melhorar! Projeção ${pm} minutos e ${ps} segundos. Acelere!`);
        else
          speak(`${ckm} quilômetros! Acelera! Você está lento! Projeção ${pm} minutos e ${ps} segundos. Força!`);
      }
    }
    lastPosRef.current = { lat: latitude, lon: longitude, time: Date.now() };
  }, []);

  const start = async () => {
    const { status: ps } = await Location.requestForegroundPermissionsAsync();
    if (ps !== 'granted') { alert('Permissão de GPS negada!'); return; }
    await activateKeepAwakeAsync();
    startRef.current = Date.now();
    pausedRef.current = 0; distRef.current = 0;
    lastPosRef.current = null; paceWin.current = [];
    lastKmRef.current = 0; elapsedRef.current = 0;
    setStatus('running'); setElapsed(0); setDistM(0);
    setCurPace(null); setAvgPace(null); setProj(null);
    setLastKm(0); setKmAlert(null); setGps('searching');
    timerRef.current = setInterval(tick, 1000);
    locSubRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 2 },
      handleLoc
    );
    speak('Corrida iniciada! Objetivo: 10 quilômetros em 1 hora. Boa sorte!');
  };

  const pause = () => {
    clearInterval(timerRef.current);
    pauseStartRef.current = Date.now();
    setStatus('paused');
    speak('Corrida pausada.');
  };

  const resume = () => {
    pausedRef.current += Date.now() - pauseStartRef.current;
    timerRef.current = setInterval(tick, 1000);
    setStatus('running');
    speak('Retomando! Vai com tudo!');
  };

  const stop = () => {
    clearInterval(timerRef.current);
    if (locSubRef.current) locSubRef.current.remove();
    deactivateKeepAwake();
    setStatus('finished'); setGps('off');
    const km = distRef.current / 1000;
    const avg = km > 0 ? elapsedRef.current / km : 0;
    speak(`Corrida encerrada! ${km.toFixed(2)} quilômetros em ${fmtTime(elapsedRef.current)}. Pace médio ${Math.floor(avg/60)} minutos e ${Math.floor(avg%60)} segundos. Parabéns!`);
  };

  const reset = () => {
    setStatus('idle'); setElapsed(0); setDistM(0);
    setCurPace(null); setAvgPace(null); setProj(null);
    setLastKm(0); setKmAlert(null); setGps('off');
  };

  const km = distM / 1000;
  const lv = proj ? alertLevel(proj) : null;
  const projColor = lv==='ok'?'#2ecc71':lv==='warn'?'#f39c12':lv==='danger'?'#e74c3c':'#555';
  const paceColor = curPace?(curPace<=390?'#2ecc71':curPace<=450?'#f39c12':'#e74c3c'):'#555';
  const alertCfg = {
    ok:    {bg:'#0d2d1a',border:'#2ecc71',color:'#2ecc71',label:'ESTÁ BEM! 👍'},
    warn:  {bg:'#2d2200',border:'#f39c12',color:'#f39c12',label:'PRECISA MELHORAR ⚠️'},
    danger:{bg:'#2d0a0a',border:'#e74c3c',color:'#e74c3c',label:'ACELERA! 🔴'},
  };
  const ac = kmAlert ? alertCfg[kmAlert.level] : null;

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
      <ScrollView contentContainerStyle={s.container}>
        <View style={s.header}>
          <Text style={s.title}>RUNNING TRACKER</Text>
          <View style={[s.badge,status==='running'?s.badgeRun:status==='paused'?s.badgePause:s.badgeIdle]}>
            <Text style={s.badgeTxt}>{status==='running'?'CORRENDO':status==='paused'?'PAUSADO':status==='finished'?'FINALIZADO':'PARADO'}</Text>
          </View>
        </View>
        <View style={s.row}>
          <View style={[s.dot,gps==='ok'?s.dotGreen:gps==='searching'?s.dotAmber:s.dotGray]}/>
          <Text style={s.small}>{gps==='ok'?'GPS ATIVO':gps==='searching'?'BUSCANDO GPS...':'GPS DESLIGADO'}</Text>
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
        <View style={s.target}>
          <View><Text style={s.small}>META 10KM</Text><Text style={s.targetVal}>1h00:00</Text></View>
          <View style={{alignItems:'flex-end'}}><Text style={s.small}>PACE ALVO</Text><Text style={s.targetVal}>6:00 /km</Text></View>
        </View>
        <View style={[s.alertBox,ac?{backgroundColor:ac.bg,borderColor:ac.border}:{backgroundColor:'#111',borderColor:'#222'}]}>
          <Text style={[s.alertTxt,ac?{color:ac.color}:{color:'#333'}]}>{ac?ac.label:status==='idle'?'INICIE A CORRIDA':'EM CORRIDA...'}</Text>
          <Text style={s.alertSub}>{ac?`${ac.km}km · projeção ${fmtTime(Math.round(ac.proj))} · pace ${fmtPace(ac.avg)}/km`:'aviso de voz a cada km completado'}</Text>
        </View>
        <View style={s.dots}>
          {Array.from({length:10},(_,i)=>{
            const n=i+1,done=n<=lastKm,active=!done&&n===Math.floor(km)+(km>0&&km<10?1:0);
            return (
              <View key={n} style={[s.kmDot,done&&s.kmDone,active&&s.kmActive]}>
                <Text style={[s.kmTxt,done&&s.kmTxtDone,active&&s.kmTxtActive]}>{n}</Text>
              </View>
            );
          })}
        </View>
        <View style={s.row}>
          <View style={[s.dot,status==='running'?s.dotGreen:s.dotGray]}/>
          <Text style={s.small}>{status==='running'?'VOZ ATIVA':'VOZ DESLIGADA'}</Text>
        </View>
        <View style={s.btnRow}>
          {status==='idle'&&<TouchableOpacity style={[s.btn,s.btnGreen]} onPress={start} activeOpacity={0.8}><Text style={s.btnTxtDark}>INICIAR CORRIDA</Text></TouchableOpacity>}
          {status==='running'&&<><TouchableOpacity style={[s.btn,s.btnAmber,{flex:0.5}]} onPress={pause} activeOpacity={0.8}><Text style={s.btnTxtDark}>PAUSA</Text></TouchableOpacity><TouchableOpacity style={[s.btn,s.btnRed]} onPress={stop} activeOpacity={0.8}><Text style={s.btnTxtLight}>PARAR</Text></TouchableOpacity></>}
          {status==='paused'&&<><TouchableOpacity style={[s.btn,s.btnGreen]} onPress={resume} activeOpacity={0.8}><Text style={s.btnTxtDark}>RETOMAR</Text></TouchableOpacity><TouchableOpacity style={[s.btn,s.btnRed]} onPress={stop} activeOpacity={0.8}><Text style={s.btnTxtLight}>PARAR</Text></TouchableOpacity></>}
          {status==='finished'&&<TouchableOpacity style={[s.btn,s.btnGreen]} onPress={reset} activeOpacity={0.8}><Text style={s.btnTxtDark}>NOVA CORRIDA</Text></TouchableOpacity>}
        </View>
      </ScrollView>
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
  row:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,marginBottom:8},
  dot:{width:7,height:7,borderRadius:4},
  dotGray:{backgroundColor:'#333'},dotGreen:{backgroundColor:'#2ecc71'},dotAmber:{backgroundColor:'#f39c12'},
  small:{fontSize:10,color:'#444',letterSpacing:2},
  timerBlock:{alignItems:'center',paddingVertical:16},
  timer:{fontSize:54,fontWeight:'700',color:'#fff',letterSpacing:-2},
  grid:{flexDirection:'row',flexWrap:'wrap',gap:10,marginBottom:12},
  card:{flex:1,minWidth:'45%',backgroundColor:'#111',borderWidth:0.5,borderColor:'#222',borderRadius:12,padding:14,alignItems:'center'},
  val:{fontSize:26,fontWeight:'700',color:'#fff',letterSpacing:-1},
  lbl:{fontSize:9,color:'#444',letterSpacing:1.5,marginTop:4,textAlign:'center'},
  target:{flexDirection:'row',justifyContent:'space-between',backgroundColor:'#111',borderWidth:0.5,borderColor:'#222',borderRadius:12,padding:14,marginBottom:12},
  targetVal:{fontSize:15,fontWeight:'700',color:'#555'},
  alertBox:{borderRadius:12,padding:14,marginBottom:12,alignItems:'center',minHeight:64,justifyContent:'center',borderWidth:1},
  alertTxt:{fontSize:15,fontWeight:'700',letterSpacing:1},
  alertSub:{fontSize:11,color:'#555',marginTop:4,textAlign:'center'},
  dots:{flexDirection:'row',justifyContent:'center',flexWrap:'wrap',gap:6,marginBottom:12},
  kmDot:{width:28,height:28,borderRadius:14,borderWidth:0.5,borderColor:'#333',backgroundColor:'#111',alignItems:'center',justifyContent:'center'},
  kmDone:{backgroundColor:'#0d2d1a',borderColor:'#2ecc71'},
  kmActive:{backgroundColor:'#2d2200',borderColor:'#f39c12'},
  kmTxt:{fontSize:10,color:'#333',fontWeight:'700'},
  kmTxtDone:{color:'#2ecc71'},kmTxtActive:{color:'#f39c12'},
  btnRow:{flexDirection:'row',gap:10,marginTop:6},
  btn:{flex:1,paddingVertical:18,borderRadius:14,alignItems:'center',justifyContent:'center'},
  btnGreen:{backgroundColor:'#2ecc71'},btnRed:{backgroundColor:'#e74c3c'},btnAmber:{backgroundColor:'#f39c12'},
  btnTxtDark:{fontSize:13,fontWeight:'700',letterSpacing:2,color:'#000'},
  btnTxtLight:{fontSize:13,fontWeight:'700',letterSpacing:2,color:'#fff'},
});