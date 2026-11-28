import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import {
  useAgenda,
  type ClienteEnEspera,
  type PedidoApartadoRegistro,
  type VentaDiaRegistro,
} from '../constants/AgendaContext';
import {
  ETIQUETA_ESTADO,
  hoyISO,
  minutosDelDia,
  normalizarSucursal,
  type CitaEquipo,
} from '../constants/AgendaTipos';
import { useBzTheme } from '../constants/BzTheme';
import { useCatalogoConfig } from '../constants/CatalogoConfigContext';
import { RolSesion, UsuarioBz } from '../constants/Sesion';
import { supabase } from '../constants/supabase';
import {
  BotonPrimario,
  BotonSecundario,
  BzSheet,
  ChipTexto,
  Divisor,
  Etiqueta,
  Fila,
  Tarjeta,
  Titulo,
  Volver,
} from './BzFase3Ui';

type SubVista = 'POS' | 'PAGO' | 'TICKET' | 'CORTE' | 'APERTURA' | 'CORTE_CERRADO';
type TabCajaPrincipal = 'COBRO' | 'PEDIDOS_TIENDA' | 'HISTORIAL';
type PasoModalAgregar = 'ELEGIR_TIPO' | 'LISTA_SERVICIOS' | 'BUSCAR_PRODUCTO' | 'PREGUNTAR_MAS';

const WHATSAPP_DESTINO = '523334881355';
const SELLOS_PARA_PREMIO = 5;
const WALLET_API_URL = 'http://192.168.100.10:3001/api/wallet/google';

const SUCURSALES_DISPONIBLES = ['Olivete', 'Centro', 'Providencia'];

type VentaDiaConSucursal = VentaDiaRegistro & { sucursal?: string };
type CitaEquipoConSucursal = CitaEquipo & { sucursal?: string };

interface GastoTurno {
  id: string;
  hora: string;
  monto: number;
  descripcion: string;
  registradoPor: string;
  fotoUri?: string;
}

interface EstadoTurnoRemoto {
  fondoInicial: number;
  horaInicioTurno: string;
  ventasOffsetTurno: number;
  gastosTurno: GastoTurno[];
  ordenesPorCliente: Record<string, LineaOrden[]>;
  propinasPorCliente: Record<string, number>;
}

interface CajaLockData {
  sessionId: string;
  usuarioId: string;
  nombre: string;
  rol: string;
  sucursal: string;
  timestamp: number;
  estadoTurno?: EstadoTurnoRemoto | null;
}

interface TurnoActivoPersistido {
  sessionId: string;
  usuarioId: string;
  sucursal: string;
  fecha: string;
  fondoInicial: number;
  horaInicioTurno: string;
  ventasOffsetTurno: number;
}

interface CorteCerradoSnapshot {
  id: string;
  fecha: string;
  horaInicio: string;
  horaCierre: string;
  responsable: string;
  sucursal: string;
  fondoInicial: number;
  totalCorteNeto: number;
  totalVentasBrutas: number;
  efectivo: number;
  tarjeta: number;
  transferencia: number;
  propinas: number;
  totalGastos: number;
  gastosLista: GastoTurno[];
  ventasLista: VentaDiaRegistro[];
}

function normalizarTelefonoWhatsApp(raw?: string): string {
  const soloDigitos = (raw ?? '').replace(/\D/g, '');
  if (!soloDigitos) return '';
  if (soloDigitos.length === 10) return `52${soloDigitos}`;
  return soloDigitos;
}

function horaActualCorta(): string {
  const d = new Date();
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'p.m.' : 'a.m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${ampm}`;
}

export interface CuentaSellos {
  clienteId: string;
  nombre: string;
  sellosAcumulados: number;
  premiosDisponibles: number;
}

interface LineaOrden {
  id: number;
  concepto: string;
  detalle: string;
  tipo: 'Servicio' | 'Producto';
  precio: number;
  cantidad: number;
}

interface Movimiento {
  id: string;
  desc: string;
  monto: string;
  esGasto: boolean;
  fotoUri?: string;
}

interface ProductoCatalogoCaja {
  id: string;
  codigoBarras: string;
  nombre: string;
  desc: string;
  precio: number;
}

interface ServicioCatalogoCaja {
  id: string;
  nombre: string;
  duracion: string;
  precio: number;
}

const CATALOGO_SERVICIOS_CAJA: ServicioCatalogoCaja[] = [
  { id: 'srv-1', nombre: 'Corte de pelo', duracion: '40 min', precio: 220 },
  { id: 'srv-2', nombre: 'Arreglo de barba', duracion: '30 min', precio: 160 },
  { id: 'srv-3', nombre: 'Corte + Barba', duracion: '60 min', precio: 340 },
  { id: 'srv-4', nombre: 'Ceja y bigote', duracion: '10 min', precio: 50 },
  { id: 'srv-5', nombre: 'Ritual toalla caliente', duracion: '25 min', precio: 150 },
  { id: 'srv-6', nombre: 'Exfoliación facial negra', duracion: '20 min', precio: 140 },
  { id: 'srv-7', nombre: 'Corte infantil', duracion: '30 min', precio: 180 },
  { id: 'srv-8', nombre: 'Tinte / Matizado de barba', duracion: '35 min', precio: 210 },
];

export const CajaScreen: React.FC<{ usuario: UsuarioBz }> = ({ usuario }) => {
  const { colors } = useBzTheme();
  const { productos } = useCatalogoConfig();
  const {
    citasEquipo,
    pedidosApartados,
    ventasHoy,
    listaEspera,
    agregarAListaEspera,
    quitarDeListaEspera,
    marcarNotificadoListaEspera,
    confirmarEntregaPedidoPorCodigo,
    registrarCobroEnCaja,
  } = useAgenda();
  const hoy = hoyISO();

  const esDueno = usuario.rol === RolSesion.DUENO;
  const esEncargado = usuario.rol === RolSesion.ENCARGADO;
  const modoSoloLectura = esDueno || esEncargado;

  const [sucursalDuenoSel, setSucursalDuenoSel] = useState<string | null>(null);

  const sucursalCaja = useMemo(() => {
    if (esDueno) {
      return normalizarSucursal(sucursalDuenoSel || usuario.sucursal || 'Olivete');
    }
    return normalizarSucursal(usuario.sucursal || 'Olivete');
  }, [esDueno, sucursalDuenoSel, usuario.sucursal]);

  const turnoStorageKey = `bz_turno_activo_${usuario.id}_${sucursalCaja.toLowerCase()}`;
  const gastosStorageKey = `bz_gastos_caja_${hoy}_${sucursalCaja.toLowerCase()}`;
  const corteCerradoStorageKey = `bz_ultimo_corte_cerrado_${hoy}_${sucursalCaja.toLowerCase()}`;

  const [tabPrincipal, setTabPrincipal] = useState<TabCajaPrincipal>('COBRO');
  const [subVista, setSubVista] = useState<SubVista>('APERTURA');
  const [turnoAbierto, setTurnoAbierto] = useState(false);
  const [horaInicioTurno, setHoraInicioTurno] = useState<string>('');
  const [fondoInicial, setFondoInicial] = useState(0);
  const [ventasOffsetTurno, setVentasOffsetTurno] = useState(0);

  const [cuentaAbiertaKey, setCuentaAbiertaKey] = useState<string | null>(null);
  const [soloProductosMostrador, setSoloProductosMostrador] = useState(false);

  const [ordenesPorCliente, setOrdenesPorCliente] = useState<Record<string, LineaOrden[]>>({});
  const [propinasPorCliente, setPropinasPorCliente] = useState<Record<string, number>>({});
  const [gastosTurno, setGastosTurno] = useState<GastoTurno[]>([]);

  const sessionTabIdRef = useRef<string>(
    `caja-${usuario.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  );
  const ultimoSyncJsonRef = useRef<string>('');

  const [verificandoAccesoCaja, setVerificandoAccesoCaja] = useState(true);
  const [bloqueoCajaPor, setBloqueoCajaPor] = useState<CajaLockData | null>(null);
  const [iniciandoTurno, setIniciandoTurno] = useState(false);

  const puedeOperarCaja = turnoAbierto && !modoSoloLectura;

  const leerLockCaja = useCallback(
    async (sucursalObjetivo: string): Promise<CajaLockData | null> => {
      try {
        const { data, error } = await supabase
          .from('caja_turnos_activos')
          .select('*')
          .eq('sucursal', sucursalObjetivo)
          .maybeSingle();

        if (error || !data) return null;
        return {
          sessionId: data.session_id,
          usuarioId: data.usuario_id,
          nombre: data.nombre,
          rol: data.rol,
          sucursal: data.sucursal,
          timestamp: new Date(data.updated_at).getTime(),
          estadoTurno: (data.estado_turno as EstadoTurnoRemoto | null) ?? null,
        };
      } catch {
        return null;
      }
    },
    [],
  );

  const aplicarSnapshotRemotoAlEspectador = useCallback((lock: CajaLockData | null) => {
    if (!lock || !lock.estadoTurno) {
      setFondoInicial(0);
      setHoraInicioTurno('');
      setVentasOffsetTurno(0);
      setGastosTurno([]);
      setOrdenesPorCliente({});
      setPropinasPorCliente({});
      return;
    }
    const snap = lock.estadoTurno;
    setFondoInicial(snap.fondoInicial ?? 0);
    setHoraInicioTurno(snap.horaInicioTurno ?? '');
    setVentasOffsetTurno(snap.ventasOffsetTurno ?? 0);
    setGastosTurno(Array.isArray(snap.gastosTurno) ? snap.gastosTurno : []);
    setOrdenesPorCliente(snap.ordenesPorCliente ?? {});
    setPropinasPorCliente(snap.propinasPorCliente ?? {});
  }, []);

  const sincronizarEstadoEnVivoSupabase = useCallback(
    async (override?: Partial<EstadoTurnoRemoto>) => {
      if (!turnoAbierto || modoSoloLectura) return;
      const snapshot: EstadoTurnoRemoto = {
        fondoInicial: override?.fondoInicial ?? fondoInicial,
        horaInicioTurno: override?.horaInicioTurno ?? horaInicioTurno,
        ventasOffsetTurno: override?.ventasOffsetTurno ?? ventasOffsetTurno,
        gastosTurno: override?.gastosTurno ?? gastosTurno,
        ordenesPorCliente: override?.ordenesPorCliente ?? ordenesPorCliente,
        propinasPorCliente: override?.propinasPorCliente ?? propinasPorCliente,
      };

      const serializado = JSON.stringify(snapshot);
      if (!override && serializado === ultimoSyncJsonRef.current) return;
      ultimoSyncJsonRef.current = serializado;

      try {
        await supabase.from('caja_turnos_activos').upsert(
          {
            sucursal: sucursalCaja,
            session_id: sessionTabIdRef.current,
            usuario_id: usuario.id,
            nombre: usuario.nombre,
            rol: usuario.rol,
            updated_at: new Date().toISOString(),
            estado_turno: snapshot,
          },
          { onConflict: 'sucursal' },
        );
      } catch {
        // Se reintentará automáticamente
      }
    },
    [
      fondoInicial,
      gastosTurno,
      horaInicioTurno,
      modoSoloLectura,
      ordenesPorCliente,
      propinasPorCliente,
      sucursalCaja,
      turnoAbierto,
      usuario.id,
      usuario.nombre,
      usuario.rol,
      ventasOffsetTurno,
    ],
  );

  useEffect(() => {
    if (turnoAbierto && !modoSoloLectura) {
      sincronizarEstadoEnVivoSupabase();
    }
  }, [
    turnoAbierto,
    modoSoloLectura,
    fondoInicial,
    horaInicioTurno,
    ventasOffsetTurno,
    gastosTurno,
    ordenesPorCliente,
    propinasPorCliente,
    sincronizarEstadoEnVivoSupabase,
  ]);

  const reclamarAccesoCaja = useCallback(
    async (forzarRelevo = false, estadoInicial?: EstadoTurnoRemoto): Promise<boolean> => {
      if (modoSoloLectura) return false;

      const actual = await leerLockCaja(sucursalCaja);
      const esMismoUsuario = actual && actual.usuarioId === usuario.id;

      if (actual && !esMismoUsuario && !forzarRelevo) {
        setBloqueoCajaPor(actual);
        setVerificandoAccesoCaja(false);
        return false;
      }

      const payloadUpsert: Record<string, unknown> = {
        sucursal: sucursalCaja,
        session_id: sessionTabIdRef.current,
        usuario_id: usuario.id,
        nombre: usuario.nombre,
        rol: usuario.rol,
        updated_at: new Date().toISOString(),
      };
      if (estadoInicial) {
        payloadUpsert.estado_turno = estadoInicial;
        ultimoSyncJsonRef.current = JSON.stringify(estadoInicial);
      }

      const { error } = await supabase
        .from('caja_turnos_activos')
        .upsert(payloadUpsert, { onConflict: 'sucursal' });

      if (error) {
        const ganador = await leerLockCaja(sucursalCaja);
        if (ganador && ganador.usuarioId !== usuario.id) {
          setBloqueoCajaPor(ganador);
          setVerificandoAccesoCaja(false);
          return false;
        }
      }

      setBloqueoCajaPor(null);
      setVerificandoAccesoCaja(false);
      return true;
    },
    [leerLockCaja, modoSoloLectura, sucursalCaja, usuario.id, usuario.nombre, usuario.rol],
  );

  useEffect(() => {
    if (esDueno && !sucursalDuenoSel) {
      setVerificandoAccesoCaja(false);
      return;
    }

    let montado = true;
    setVerificandoAccesoCaja(true);

    const inicializarEstadoCaja = async () => {
      const actual = await leerLockCaja(sucursalCaja);
      if (!montado) return;

      if (modoSoloLectura) {
        if (actual && actual.usuarioId === usuario.id) {
          await supabase.from('caja_turnos_activos').delete().eq('sucursal', sucursalCaja);
          if (!montado) return;
          setBloqueoCajaPor(null);
          aplicarSnapshotRemotoAlEspectador(null);
        } else {
          setBloqueoCajaPor(actual);
          aplicarSnapshotRemotoAlEspectador(actual);
        }
        setTurnoAbierto(false);
        setCuentaAbiertaKey(null);
        setSubVista('POS');
        setVerificandoAccesoCaja(false);
        return;
      }

      if (actual && actual.usuarioId === usuario.id) {
        await supabase
          .from('caja_turnos_activos')
          .update({
            session_id: sessionTabIdRef.current,
            updated_at: new Date().toISOString(),
          })
          .eq('sucursal', sucursalCaja)
          .eq('usuario_id', usuario.id);

        if (actual.estadoTurno) {
          setFondoInicial(actual.estadoTurno.fondoInicial ?? 0);
          setHoraInicioTurno(actual.estadoTurno.horaInicioTurno ?? '');
          setVentasOffsetTurno(actual.estadoTurno.ventasOffsetTurno ?? 0);
          setGastosTurno(actual.estadoTurno.gastosTurno ?? []);
          setOrdenesPorCliente(actual.estadoTurno.ordenesPorCliente ?? {});
          setPropinasPorCliente(actual.estadoTurno.propinasPorCliente ?? {});
        } else {
          try {
            const rawTurno = await AsyncStorage.getItem(turnoStorageKey);
            const turnoGuardado: TurnoActivoPersistido | null = rawTurno ? JSON.parse(rawTurno) : null;
            if (turnoGuardado && turnoGuardado.fecha === hoy) {
              setFondoInicial(turnoGuardado.fondoInicial);
              setHoraInicioTurno(turnoGuardado.horaInicioTurno);
              setVentasOffsetTurno(turnoGuardado.ventasOffsetTurno);
            }
          } catch {
            // Ignorar
          }
        }

        if (!montado) return;
        setBloqueoCajaPor(null);
        setTurnoAbierto(true);
        setSubVista('POS');
        setVerificandoAccesoCaja(false);
        return;
      }

      if (actual && actual.usuarioId !== usuario.id) {
        setBloqueoCajaPor(actual);
        setTurnoAbierto(false);
        setVerificandoAccesoCaja(false);
        return;
      }

      try {
        const rawTurno = await AsyncStorage.getItem(turnoStorageKey);
        const turnoGuardado: TurnoActivoPersistido | null = rawTurno ? JSON.parse(rawTurno) : null;
        if (
          turnoGuardado &&
          turnoGuardado.usuarioId === usuario.id &&
          turnoGuardado.fecha === hoy &&
          turnoGuardado.sucursal === sucursalCaja
        ) {
          const rawGastos = await AsyncStorage.getItem(gastosStorageKey);
          const gastosLocales: GastoTurno[] = rawGastos ? JSON.parse(rawGastos) : [];
          const estadoRestaurado: EstadoTurnoRemoto = {
            fondoInicial: turnoGuardado.fondoInicial,
            horaInicioTurno: turnoGuardado.horaInicioTurno,
            ventasOffsetTurno: turnoGuardado.ventasOffsetTurno,
            gastosTurno: Array.isArray(gastosLocales) ? gastosLocales : [],
            ordenesPorCliente: {},
            propinasPorCliente: {},
          };
          const ok = await reclamarAccesoCaja(false, estadoRestaurado);
          if (!montado) return;
          if (ok) {
            setFondoInicial(turnoGuardado.fondoInicial);
            setHoraInicioTurno(turnoGuardado.horaInicioTurno);
            setVentasOffsetTurno(turnoGuardado.ventasOffsetTurno);
            setGastosTurno(estadoRestaurado.gastosTurno);
            setTurnoAbierto(true);
            setSubVista('POS');
            setVerificandoAccesoCaja(false);
            return;
          }
        }
      } catch {
        // Ignorar
      }

      if (!montado) return;
      setBloqueoCajaPor(null);
      setTurnoAbierto(false);
      setSubVista('APERTURA');
      setVerificandoAccesoCaja(false);
    };

    inicializarEstadoCaja();

    const intervalo = setInterval(async () => {
      if (!montado) return;
      if (modoSoloLectura) {
        const actual = await leerLockCaja(sucursalCaja);
        if (!montado) return;
        setBloqueoCajaPor(actual);
        aplicarSnapshotRemotoAlEspectador(actual);
      } else if (!turnoAbierto) {
        const actual = await leerLockCaja(sucursalCaja);
        if (!montado) return;
        if (actual && actual.usuarioId !== usuario.id) {
          setBloqueoCajaPor(actual);
        } else if (!actual) {
          setBloqueoCajaPor(null);
        }
      }
    }, 3000);

    const canal = supabase
      .channel(`caja-realtime-${sucursalCaja}-${usuario.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'caja_turnos_activos',
        },
        async (payload) => {
          if (!montado) return;
          const rowNew = payload.new as Record<string, unknown> | undefined;
          const rowOld = payload.old as Record<string, unknown> | undefined;
          const sucursalEvento = (rowNew?.sucursal || rowOld?.sucursal) as string | undefined;

          if (sucursalEvento && normalizarSucursal(sucursalEvento) !== sucursalCaja) {
            return;
          }

          if (payload.eventType === 'DELETE') {
            setBloqueoCajaPor(null);
            if (modoSoloLectura) {
              aplicarSnapshotRemotoAlEspectador(null);
              setCuentaAbiertaKey(null);
            }
            return;
          }

          const actual = await leerLockCaja(sucursalCaja);
          if (!montado) return;

          if (modoSoloLectura) {
            setBloqueoCajaPor(actual);
            aplicarSnapshotRemotoAlEspectador(actual);
          } else if (actual && actual.usuarioId !== usuario.id) {
            setBloqueoCajaPor(actual);
          } else if (!actual) {
            setBloqueoCajaPor(null);
          }
        },
      )
      .subscribe();

    return () => {
      montado = false;
      clearInterval(intervalo);
      supabase.removeChannel(canal);
    };
  }, [
    aplicarSnapshotRemotoAlEspectador,
    esDueno,
    gastosStorageKey,
    hoy,
    leerLockCaja,
    modoSoloLectura,
    reclamarAccesoCaja,
    sucursalCaja,
    sucursalDuenoSel,
    turnoAbierto,
    turnoStorageKey,
    usuario.id,
  ]);

  const [cuentasSellos, setCuentasSellos] = useState<Record<string, CuentaSellos>>({});

  const registrarSelloPorPago = (params: { clienteId: string; nombreCliente: string }) => {
    const previa = cuentasSellos[params.clienteId];
    const sellosNuevos = (previa?.sellosAcumulados ?? 0) + 1;
    const ganoPremioNuevo = sellosNuevos % SELLOS_PARA_PREMIO === 0;
    const premiosNuevos = (previa?.premiosDisponibles ?? 0) + (ganoPremioNuevo ? 1 : 0);

    const cuentaActualizada: CuentaSellos = {
      clienteId: params.clienteId,
      nombre: params.nombreCliente,
      sellosAcumulados: sellosNuevos,
      premiosDisponibles: premiosNuevos,
    };

    setCuentasSellos((prev) => ({
      ...prev,
      [params.clienteId]: cuentaActualizada,
    }));

    return { cuentaActualizada, ganoPremioNuevo };
  };

  // Mapeo robusto conectado al inventario real (soporta precios numéricos, en texto "$180", y stock real)
  const catalogoProductosReales = useMemo<ProductoCatalogoCaja[]>(
    () =>
      productos
        .filter((p) => p.activo !== false)
        .map((p) => {
          const extra = p as unknown as Record<string, unknown>;
          const codigoReal =
            extra.codigoBarras ||
            extra.codigo_barras ||
            extra.barcode ||
            extra.codigo ||
            extra.ean ||
            extra.sku ||
            String(p.id).slice(0, 8).toUpperCase();

          const rawPrecio =
            p.precio ??
            extra.precioVenta ??
            extra.precio_venta ??
            extra.precioPublico ??
            extra.precio_publico ??
            extra.price ??
            0;

          const precioLimpio =
            typeof rawPrecio === 'number'
              ? rawPrecio
              : parseFloat(String(rawPrecio).replace(/[^0-9.]/g, '')) || 0;

          const stockReal = Number(p.stock ?? extra.existencia ?? extra.cantidad ?? 0);

          return {
            id: String(p.id),
            codigoBarras: String(codigoReal).trim(),
            nombre: p.nombre,
            desc: `${p.categoria || 'Tienda'} · Stock: ${stockReal}`,
            precio: precioLimpio,
          };
        }),
    [productos],
  );

  const [ultimoCorteCerrado, setUltimoCorteCerrado] = useState<CorteCerradoSnapshot | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(corteCerradoStorageKey)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as CorteCerradoSnapshot;
          if (parsed && parsed.id) {
            setUltimoCorteCerrado(parsed);
          } else {
            setUltimoCorteCerrado(null);
          }
        } else {
          setUltimoCorteCerrado(null);
        }
      })
      .catch(() => setUltimoCorteCerrado(null));
  }, [corteCerradoStorageKey]);

  const ventasSucursalHoy = useMemo(
    () =>
      (ventasHoy as VentaDiaConSucursal[]).filter(
        (v) => !v.sucursal || normalizarSucursal(v.sucursal) === sucursalCaja,
      ),
    [ventasHoy, sucursalCaja],
  );

  const ventasTurnoActual = useMemo(
    () => ventasSucursalHoy.slice(0, Math.max(0, ventasSucursalHoy.length - ventasOffsetTurno)),
    [ventasSucursalHoy, ventasOffsetTurno],
  );

  const clientesEnProceso = useMemo(
    () =>
      (citasEquipo as CitaEquipoConSucursal[])
        .filter(
          (c) =>
            c.fechaISO === hoy &&
            (!c.sucursal || normalizarSucursal(c.sucursal) === sucursalCaja) &&
            (c.estado === 'EN_SERVICIO' || c.estado === 'POR_COBRAR'),
        )
        .sort((a, b) => {
          if (a.estado !== b.estado) return a.estado === 'POR_COBRAR' ? -1 : 1;
          return minutosDelDia(a) - minutosDelDia(b);
        }),
    [citasEquipo, hoy, sucursalCaja],
  );

  const listaEsperaSucursal = useMemo(
    () =>
      listaEspera.filter(
        (e) => !e.sucursal || normalizarSucursal(e.sucursal) === sucursalCaja,
      ),
    [listaEspera, sucursalCaja],
  );

  const pedidosSucursal = useMemo(
    () =>
      pedidosApartados.filter(
        (p) => !p.sucursal || normalizarSucursal(p.sucursal) === sucursalCaja,
      ),
    [pedidosApartados, sucursalCaja],
  );

  const [modalNuevaEsperaAbierto, setModalNuevaEsperaAbierto] = useState(false);

  const onNotificarLugarDisponible = async (cliente: ClienteEnEspera) => {
    if (!puedeOperarCaja) return;
    await marcarNotificadoListaEspera(cliente.id);

    const telefonoDestino = normalizarTelefonoWhatsApp(cliente.telefono);
    if (!telefonoDestino) return;

    const sucursalTexto = cliente.sucursal || sucursalCaja || 'BarberZone';
    const mensaje = [
      `¡Hola *${cliente.nombre}*! 💈`,
      `Ya tenemos *lugar disponible* en *BarberZone ${sucursalTexto}* para tu *${cliente.servicio}*.`,
      `Cuando gustes pasar, ya te estamos esperando. ✂️`,
    ].join('\n');

    const url = `https://wa.me/${telefonoDestino}?text=${encodeURIComponent(mensaje)}`;
    try {
      await Linking.openURL(url);
    } catch {
      // Ignorar
    }
  };

  const eliminarDeEspera = (id: string) => {
    if (!puedeOperarCaja) return;
    quitarDeListaEspera(id);
  };

  useEffect(() => {
    if (modoSoloLectura || !turnoAbierto) return;
    setOrdenesPorCliente((prev) => {
      let cambio = false;
      const next = { ...prev };
      clientesEnProceso.forEach((cita) => {
        if (!next[cita.id]) {
          next[cita.id] = [
            {
              id: 1,
              concepto: cita.servicio,
              detalle: `${cita.barberoNombre} · Servicio inicial`,
              tipo: 'Servicio',
              precio: cita.precio,
              cantidad: 1,
            },
          ];
          cambio = true;
        }
      });
      if (!next['MOSTRADOR']) {
        next['MOSTRADOR'] = [];
        cambio = true;
      }
      return cambio ? next : prev;
    });
  }, [clientesEnProceso, modoSoloLectura, turnoAbierto]);

  const citaSeleccionada = useMemo(
    () =>
      cuentaAbiertaKey && cuentaAbiertaKey !== 'MOSTRADOR'
        ? clientesEnProceso.find((c) => c.id === cuentaAbiertaKey) ?? null
        : null,
    [cuentaAbiertaKey, clientesEnProceso],
  );

  const esModoSoloProductos = cuentaAbiertaKey === 'MOSTRADOR' && soloProductosMostrador;

  const clienteOrdenNombre = citaSeleccionada
    ? citaSeleccionada.clienteNombre
    : esModoSoloProductos
    ? 'Venta de productos'
    : 'Cliente mostrador';
  const barberoOrdenId = citaSeleccionada ? citaSeleccionada.barberoId : undefined;
  const barberoOrdenNombre = citaSeleccionada ? citaSeleccionada.barberoNombre : undefined;
  const etiquetaTurnoOrden = citaSeleccionada
    ? `Cita ${citaSeleccionada.horaTexto} · ${ETIQUETA_ESTADO[citaSeleccionada.estado]}`
    : esModoSoloProductos
    ? 'Escaneo rápido · Solo productos'
    : 'Venta directa en mostrador';

  const lineasActuales: LineaOrden[] = useMemo(() => {
    const base = cuentaAbiertaKey ? ordenesPorCliente[cuentaAbiertaKey] ?? [] : [];
    return esModoSoloProductos ? base.filter((l) => l.tipo === 'Producto') : base;
  }, [cuentaAbiertaKey, ordenesPorCliente, esModoSoloProductos]);

  const propinaPctActual: number =
    cuentaAbiertaKey && !esModoSoloProductos ? propinasPorCliente[cuentaAbiertaKey] ?? 0 : 0;

  const subtotal = lineasActuales.reduce((acc, l) => acc + l.precio * l.cantidad, 0);
  const propinaMonto = esModoSoloProductos ? 0 : Math.trunc((subtotal * propinaPctActual) / 100);
  const totalOrden = subtotal + propinaMonto;

  const [metodoPago, setMetodoPago] = useState('Efectivo');
  const [efectivoRecibido, setEfectivoRecibido] = useState('0');
  const [ultimoFolio, setUltimoFolio] = useState('OLI-000001');
  const [ultimoTotalCobrado, setUltimoTotalCobrado] = useState(0);
  const [ultimasLineasTicket, setUltimasLineasTicket] = useState<LineaOrden[]>([]);
  const [ultimoClienteTicket, setUltimoClienteTicket] = useState('');
  const [ultimoBarberoTicket, setUltimoBarberoTicket] = useState<string | undefined>(undefined);
  const [ultimoSubtotalTicket, setUltimoSubtotalTicket] = useState(0);
  const [ultimaPropinaTicket, setUltimaPropinaTicket] = useState(0);
  const [ultimaCuentaSellos, setUltimaCuentaSellos] = useState<CuentaSellos | null>(null);
  const [ganoPremioEnPago, setGanoPremioEnPago] = useState(false);
  const [ultimaWalletUrl, setUltimaWalletUrl] = useState<string | null>(null);

  const [modalGastoAbierto, setModalGastoAbierto] = useState(false);
  const [fotoComprobantePreview, setFotoComprobantePreview] = useState<string | null>(null);

  useEffect(() => {
    if (modoSoloLectura) return;
    AsyncStorage.getItem(gastosStorageKey)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setGastosTurno(parsed);
          }
        }
      })
      .catch(() => {});
  }, [gastosStorageKey, modoSoloLectura]);

  const agregarGastoPersonalizado = async (nuevo: Omit<GastoTurno, 'id' | 'hora' | 'registradoPor'>) => {
    if (!puedeOperarCaja) return;
    const registro: GastoTurno = {
      id: `gasto-${Date.now()}`,
      hora: horaActualCorta(),
      monto: nuevo.monto,
      descripcion: nuevo.descripcion,
      registradoPor: usuario.nombre,
      fotoUri: nuevo.fotoUri,
    };
    const siguiente = [registro, ...gastosTurno];
    setGastosTurno(siguiente);
    setModalGastoAbierto(false);
    try {
      await AsyncStorage.setItem(gastosStorageKey, JSON.stringify(siguiente));
      await sincronizarEstadoEnVivoSupabase({ gastosTurno: siguiente });
    } catch {
      // Ignorar
    }
  };

  const totalGastos = useMemo(
    () => gastosTurno.reduce((acc, g) => acc + g.monto, 0),
    [gastosTurno],
  );

  const resumenCorte = useMemo(() => {
    let efectivoVentas = 0;
    let tarjeta = 0;
    let transferencia = 0;
    let propinas = 0;

    ventasTurnoActual.forEach((v) => {
      const m = (v.metodoPago || 'Efectivo').toLowerCase();
      if (m.includes('tarj')) {
        tarjeta += v.total;
      } else if (m.includes('transf')) {
        transferencia += v.total;
      } else {
        efectivoVentas += v.total;
      }
      propinas += v.propina || 0;
    });

    const efectivoEsperado = Math.max(0, fondoInicial + efectivoVentas - totalGastos);

    return {
      efectivoEsperado,
      tarjeta,
      transferencia,
      propinas,
    };
  }, [ventasTurnoActual, fondoInicial, totalGastos]);

  const movimientosCorte = useMemo<Movimiento[]>(() => {
    const deGastos: Movimiento[] = gastosTurno.map((g) => ({
      id: g.id,
      desc: `${g.hora} · Gasto: ${g.descripcion} (${g.registradoPor})`,
      monto: `-$${g.monto}`,
      esGasto: true,
      fotoUri: g.fotoUri,
    }));
    const deVentas: Movimiento[] = ventasTurnoActual.map((v) => ({
      id: v.id,
      desc: `${v.hora} · Cobro #${v.folio} (${v.clienteNombre})`,
      monto: `+$${v.total}`,
      esGasto: false,
    }));
    return [...deGastos, ...deVentas];
  }, [gastosTurno, ventasTurnoActual]);

  const [modalAgregarAbierto, setModalAgregarAbierto] = useState(false);
  const [escanerProductosPosAbierto, setEscanerProductosPosAbierto] = useState(false);

  const pedidosPendientesCount = useMemo(
    () => pedidosSucursal.filter((p) => p.estado === 'PENDIENTE').length,
    [pedidosSucursal],
  );

  /* ============================================================================
   * PANTALLA INICIAL PARA EL DUEÑO: ELEGIR QUÉ SUCURSAL QUIERE VER
   * ========================================================================== */
  if (esDueno && !sucursalDuenoSel) {
    return (
      <VistaSelectorSucursalDueno
        usuario={usuario}
        sucursales={SUCURSALES_DISPONIBLES}
        onSeleccionarSucursal={(suc) => {
          setSucursalDuenoSel(suc);
          setCuentaAbiertaKey(null);
          setSoloProductosMostrador(false);
          setTabPrincipal('COBRO');
          setSubVista('POS');
        }}
      />
    );
  }

  /* ============================================================================
   * PANTALLA DE VERIFICACIÓN O BLOQUEO SI OTRO CAJERO ESTÁ EN LÍNEA
   * ========================================================================== */
  if (verificandoAccesoCaja) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
          Cargando caja de Sucursal {sucursalCaja}...
        </Text>
      </View>
    );
  }

  if (bloqueoCajaPor && !modoSoloLectura) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 24,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 460,
            backgroundColor: colors.BzCard,
            borderRadius: 20,
            borderWidth: 1.5,
            borderColor: colors.BzWarning,
            padding: 24,
            alignItems: 'center',
            gap: 14,
          }}
        >
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              backgroundColor: '#221E14',
              borderWidth: 1.5,
              borderColor: '#E2C46D',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 28 }}>🔒</Text>
          </View>

          <Text style={{ color: colors.BzText, fontSize: 20, fontWeight: '800', textAlign: 'center' }}>
            Actualmente hay una cajera en línea
          </Text>

          <Text style={{ color: colors.BzMuted, fontSize: 13.5, textAlign: 'center', lineHeight: 20 }}>
            La caja de <Text style={{ color: colors.BzText, fontWeight: '700' }}>Sucursal {sucursalCaja}</Text> está
            siendo operada en este momento por{' '}
            <Text style={{ color: '#E2C46D', fontWeight: '700' }}>{bloqueoCajaPor.nombre}</Text> ({bloqueoCajaPor.rol}).
            {'\n\n'}Por seguridad del corte de caja, solo puede haber 1 operador activo a la vez.
          </Text>

          <View style={{ width: '100%', gap: 10, marginTop: 6 }}>
            <BotonPrimario
              texto="Reintentar acceso"
              height={48}
              onPress={async () => {
                const actual = await leerLockCaja(sucursalCaja);
                if (!actual || actual.usuarioId === usuario.id) {
                  setBloqueoCajaPor(null);
                } else {
                  setBloqueoCajaPor(actual);
                }
              }}
            />
          </View>
        </View>
      </View>
    );
  }

  const agregarConceptoACuenta = (
    concepto: string,
    detalle: string,
    tipo: 'Servicio' | 'Producto',
    precioUnitario: number,
    cantidad: number,
    cuentaDestino?: string,
  ) => {
    const keyDestino = cuentaDestino ?? cuentaAbiertaKey;
    if (!keyDestino || !puedeOperarCaja) return;

    setOrdenesPorCliente((prev) => {
      const lista = prev[keyDestino] ?? [];
      const existenteIdx = lista.findIndex(
        (l) => l.tipo === tipo && l.concepto.toLowerCase() === concepto.toLowerCase(),
      );

      if (existenteIdx >= 0) {
        const actualizada = [...lista];
        actualizada[existenteIdx] = {
          ...actualizada[existenteIdx],
          cantidad: actualizada[existenteIdx].cantidad + cantidad,
        };
        return { ...prev, [keyDestino]: actualizada };
      }

      const nuevoId = Math.max(0, ...lista.map((l) => l.id)) + 1;
      return {
        ...prev,
        [keyDestino]: [
          ...lista,
          {
            id: nuevoId,
            concepto,
            detalle,
            tipo,
            precio: precioUnitario,
            cantidad,
          },
        ],
      };
    });
  };

  const abrirVistaCobroSoloProductos = (productoInicial?: ProductoCatalogoCaja) => {
    if (!puedeOperarCaja) return;

    setOrdenesPorCliente((prev) => {
      const actualesMostrador = (prev['MOSTRADOR'] ?? []).filter((l) => l.tipo === 'Producto');
      if (!productoInicial) {
        return { ...prev, MOSTRADOR: actualesMostrador };
      }

      const idxExistente = actualesMostrador.findIndex(
        (l) => l.concepto.toLowerCase() === productoInicial.nombre.toLowerCase(),
      );

      if (idxExistente >= 0) {
        const copia = [...actualesMostrador];
        copia[idxExistente] = {
          ...copia[idxExistente],
          cantidad: copia[idxExistente].cantidad + 1,
        };
        return { ...prev, MOSTRADOR: copia };
      }

      const nuevoId = Math.max(0, ...actualesMostrador.map((l) => l.id)) + 1;
      return {
        ...prev,
        MOSTRADOR: [
          ...actualesMostrador,
          {
            id: nuevoId,
            concepto: productoInicial.nombre,
            detalle: productoInicial.desc,
            tipo: 'Producto',
            precio: productoInicial.precio,
            cantidad: 1,
          },
        ],
      };
    });

    setPropinasPorCliente((prev) => ({ ...prev, MOSTRADOR: 0 }));
    setSoloProductosMostrador(true);
    setCuentaAbiertaKey('MOSTRADOR');
    setTabPrincipal('COBRO');
    setSubVista('POS');
  };

  const quitarLineaDeCuenta = (lineaId: number) => {
    if (!cuentaAbiertaKey || !puedeOperarCaja) return;
    setOrdenesPorCliente((prev) => ({
      ...prev,
      [cuentaAbiertaKey]: (prev[cuentaAbiertaKey] ?? []).filter((l) => l.id !== lineaId),
    }));
  };

  const obtenerUrlGoogleWallet = async (params: {
    clienteId: string;
    nombre: string;
    sellos: number;
    folio: string;
  }): Promise<string | null> => {
    try {
      const res = await fetch(WALLET_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      return data?.ok && typeof data?.url === 'string' ? data.url : null;
    } catch {
      return null;
    }
  };

  const abrirWhatsAppConTicket = async (datos: {
    folio: string;
    sucursal: string;
    clienteNombre: string;
    barberoNombre?: string;
    lineas: LineaOrden[];
    subtotal: number;
    propina: number;
    metodo: string;
    total: number;
    cuentaSellos: CuentaSellos;
    ganoPremio: boolean;
    walletUrl?: string | null;
  }) => {
    const detalleLineas =
      datos.lineas.length > 0
        ? datos.lineas
            .map((l) => `• ${l.cantidad > 1 ? `${l.cantidad}× ` : ''}${l.concepto} ($${l.precio * l.cantidad})`)
            .join('\n')
        : '• Servicio / Producto en sucursal';

    const sellosEnCiclo = datos.cuentaSellos.sellosAcumulados % SELLOS_PARA_PREMIO;
    const textoSellos = datos.ganoPremio
      ? `🎉 *¡CUPÓN COMPLETADO!* Ganaste 1 servicio gratis (${datos.cuentaSellos.premiosDisponibles} disponible(s)).`
      : `🎟️ *BarberZone Premia:* ${sellosEnCiclo === 0 ? SELLOS_PARA_PREMIO : sellosEnCiclo}/${SELLOS_PARA_PREMIO} sellos activados (ID: ${datos.cuentaSellos.clienteId}).`;

    const mensaje = [
      `*TICKET DE COMPRA · BARBERZONE ${datos.sucursal.toUpperCase()}*`,
      `Folio: *${datos.folio}*`,
      `Cliente: ${datos.clienteNombre}`,
      datos.barberoNombre ? `Barbero: ${datos.barberoNombre}` : null,
      ``,
      `*Detalle:*`,
      detalleLineas,
      ``,
      `Subtotal: $${datos.subtotal}`,
      datos.propina > 0 ? `Propina: $${datos.propina}` : null,
      `Método de pago: ${datos.metodo}`,
      `*TOTAL PAGADO: $${datos.total}*`,
      ``,
      textoSellos,
      datos.walletUrl ? `\n📲 *Guarda tu tarjeta en Google Wallet:*\n${datos.walletUrl}` : null,
      `¡Gracias por tu preferencia!`,
    ]
      .filter((linea) => linea !== null)
      .join('\n');

    const url = `https://wa.me/${WHATSAPP_DESTINO}?text=${encodeURIComponent(mensaje)}`;
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      return false;
    }
  };

  /* ============================================================================
   * VISTA DE APERTURA OBLIGATORIA ("EMPEZAR TURNO") — SOLO CAJERO
   * ========================================================================== */
  if (!modoSoloLectura && (subVista === 'APERTURA' || (!turnoAbierto && subVista !== 'CORTE_CERRADO'))) {
    return (
      <VistaAperturaTurno
        usuario={usuario}
        iniciandoTurno={iniciandoTurno}
        ultimoCorteCerrado={ultimoCorteCerrado}
        onVerUltimoCorteCerrado={() => setSubVista('CORTE_CERRADO')}
        onEmpezarTurno={async (fondo) => {
          if (iniciandoTurno) return;
          setIniciandoTurno(true);
          try {
            const horaInicio = horaActualCorta();
            const offset = ventasSucursalHoy.length;

            const estadoInicialRemoto: EstadoTurnoRemoto = {
              fondoInicial: fondo,
              horaInicioTurno: horaInicio,
              ventasOffsetTurno: offset,
              gastosTurno: [],
              ordenesPorCliente,
              propinasPorCliente: {},
            };

            const obtuvoCandado = await reclamarAccesoCaja(false, estadoInicialRemoto);
            if (!obtuvoCandado) return;

            const estadoPersistido: TurnoActivoPersistido = {
              sessionId: sessionTabIdRef.current,
              usuarioId: usuario.id,
              sucursal: sucursalCaja,
              fecha: hoy,
              fondoInicial: fondo,
              horaInicioTurno: horaInicio,
              ventasOffsetTurno: offset,
            };

            await AsyncStorage.setItem(turnoStorageKey, JSON.stringify(estadoPersistido)).catch(() => {});
            await AsyncStorage.removeItem(gastosStorageKey).catch(() => {});

            setFondoInicial(fondo);
            setHoraInicioTurno(horaInicio);
            setVentasOffsetTurno(offset);
            setGastosTurno([]);
            setCuentaAbiertaKey(null);
            setSoloProductosMostrador(false);
            setTurnoAbierto(true);
            setSubVista('POS');
          } finally {
            setIniciandoTurno(false);
          }
        }}
      />
    );
  }

  /* ============================================================================
   * VISTA BLOQUEADA DE SOLO LECTURA DEL CORTE YA CERRADO
   * ========================================================================== */
  if (!modoSoloLectura && subVista === 'CORTE_CERRADO' && ultimoCorteCerrado) {
    return (
      <>
        <VistaCorteCerradoBloqueado
          corte={ultimoCorteCerrado}
          onVerComprobante={(uri) => setFotoComprobantePreview(uri)}
          onEmpezarNuevoTurno={() => setSubVista('APERTURA')}
        />

        <BzSheet
          visible={fotoComprobantePreview !== null}
          onDismiss={() => setFotoComprobantePreview(null)}
        >
          <Titulo texto="Comprobante de gasto (Solo lectura)" size={20} />
          {fotoComprobantePreview && (
            <Image
              source={{ uri: fotoComprobantePreview }}
              style={{
                width: '100%',
                height: 320,
                borderRadius: 14,
                backgroundColor: colors.BzBg,
              }}
              resizeMode="contain"
            />
          )}
          <BotonPrimario
            texto="Cerrar comprobante"
            height={46}
            onPress={() => setFotoComprobantePreview(null)}
          />
        </BzSheet>
      </>
    );
  }

  if (subVista === 'PAGO' && !modoSoloLectura) {
    return (
      <VistaPago
        soloProductos={esModoSoloProductos}
        clienteNombre={clienteOrdenNombre}
        barberoNombre={barberoOrdenNombre}
        lineas={lineasActuales}
        subtotal={subtotal}
        propinaPct={propinaPctActual}
        propinaMonto={propinaMonto}
        total={totalOrden}
        metodo={metodoPago}
        recibido={efectivoRecibido}
        onCambiarPropina={(pct) => {
          if (!cuentaAbiertaKey || esModoSoloProductos) return;
          const nuevoPropina = Math.trunc((subtotal * pct) / 100);
          const nuevoTotal = subtotal + nuevoPropina;
          setPropinasPorCliente((prev) => ({ ...prev, [cuentaAbiertaKey]: pct }));
          if (efectivoRecibido === String(totalOrden)) {
            setEfectivoRecibido(String(nuevoTotal));
          }
        }}
        onCambiarMetodo={setMetodoPago}
        onCambiarRecibido={setEfectivoRecibido}
        onVolver={() => setSubVista('POS')}
        onConfirmarPago={() => {
          if (!puedeOperarCaja) return;
          const folio = `OLI-${String(ventasHoy.length + 1).padStart(6, '0')}`;
          const snapshotLineas = [...lineasActuales];
          setUltimoTotalCobrado(totalOrden);
          setUltimoFolio(folio);
          setUltimasLineasTicket(snapshotLineas);
          setUltimoClienteTicket(clienteOrdenNombre);
          setUltimoBarberoTicket(barberoOrdenNombre);
          setUltimoSubtotalTicket(subtotal);
          setUltimaPropinaTicket(propinaMonto);

          const clienteIdUnico = `BZ-${clienteOrdenNombre.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || '1001'}`;

          const { cuentaActualizada, ganoPremioNuevo } = registrarSelloPorPago({
            clienteId: clienteIdUnico,
            nombreCliente: clienteOrdenNombre,
          });

          setUltimaCuentaSellos(cuentaActualizada);
          setGanoPremioEnPago(ganoPremioNuevo);
          setUltimaWalletUrl(null);

          registrarCobroEnCaja({
            citaId: citaSeleccionada?.id,
            barberoId: barberoOrdenId,
            barberoNombre: barberoOrdenNombre,
            clienteNombre: clienteOrdenNombre,
            folio,
            conceptos: snapshotLineas.map((l) => ({
              nombre: l.cantidad > 1 ? `${l.cantidad}× ${l.concepto}` : l.concepto,
              tipo: l.tipo,
              precio: l.precio * l.cantidad,
            })),
            subtotal,
            propina: propinaMonto,
            total: totalOrden,
            metodoPago,
          });

          if (cuentaAbiertaKey === 'MOSTRADOR') {
            setOrdenesPorCliente((prev) => ({ ...prev, MOSTRADOR: [] }));
          }

          setSubVista('TICKET');
          obtenerUrlGoogleWallet({
            clienteId: clienteIdUnico,
            nombre: clienteOrdenNombre,
            sellos: cuentaActualizada.sellosAcumulados,
            folio,
          }).then((walletUrl) => {
            setUltimaWalletUrl(walletUrl);
            abrirWhatsAppConTicket({
              folio,
              sucursal: sucursalCaja,
              clienteNombre: clienteOrdenNombre,
              barberoNombre: barberoOrdenNombre,
              lineas: snapshotLineas,
              subtotal,
              propina: propinaMonto,
              metodo: metodoPago,
              total: totalOrden,
              cuentaSellos: cuentaActualizada,
              ganoPremio: ganoPremioNuevo,
              walletUrl,
            });
          });
        }}
      />
    );
  }

  if (subVista === 'TICKET' && !modoSoloLectura) {
    return (
      <VistaCobroRegistrado
        soloProductos={esModoSoloProductos}
        folio={ultimoFolio}
        sucursal={sucursalCaja}
        clienteNombre={ultimoClienteTicket}
        barberoNombre={ultimoBarberoTicket}
        lineas={ultimasLineasTicket}
        subtotal={ultimoSubtotalTicket}
        propina={ultimaPropinaTicket}
        metodo={metodoPago}
        total={ultimoTotalCobrado}
        cuentaSellos={ultimaCuentaSellos}
        ganoPremio={ganoPremioEnPago}
        sellosParaPremio={SELLOS_PARA_PREMIO}
        walletUrl={ultimaWalletUrl}
        onGuardarWalletUrl={setUltimaWalletUrl}
        onReenviarWhatsApp={async () => {
          if (!ultimaCuentaSellos) return false;
          const urlFinal =
            ultimaWalletUrl ||
            (await obtenerUrlGoogleWallet({
              clienteId: ultimaCuentaSellos.clienteId,
              nombre: ultimaCuentaSellos.nombre,
              sellos: ultimaCuentaSellos.sellosAcumulados,
              folio: ultimoFolio,
            }));
          if (urlFinal) setUltimaWalletUrl(urlFinal);
          return abrirWhatsAppConTicket({
            folio: ultimoFolio,
            sucursal: sucursalCaja,
            clienteNombre: ultimoClienteTicket,
            barberoNombre: ultimoBarberoTicket,
            lineas: ultimasLineasTicket,
            subtotal: ultimoSubtotalTicket,
            propina: ultimaPropinaTicket,
            metodo: metodoPago,
            total: ultimoTotalCobrado,
            cuentaSellos: ultimaCuentaSellos,
            ganoPremio: ganoPremioEnPago,
            walletUrl: urlFinal,
          });
        }}
        onNuevaVenta={() => {
          setCuentaAbiertaKey(null);
          setSoloProductosMostrador(false);
          setSubVista('POS');
        }}
      />
    );
  }

  if (subVista === 'CORTE') {
    return (
      <>
        <VistaCorteCaja
          usuario={usuario}
          sucursalNombre={sucursalCaja}
          soloLectura={modoSoloLectura}
          turnoEnVivoActivo={Boolean(bloqueoCajaPor)}
          cajeraActivaNombre={bloqueoCajaPor?.nombre}
          horaInicio={horaInicioTurno}
          fondoInicial={fondoInicial}
          efectivo={resumenCorte.efectivoEsperado}
          tarjeta={resumenCorte.tarjeta}
          transferencia={resumenCorte.transferencia}
          propinas={resumenCorte.propinas}
          gastos={totalGastos}
          gastosLista={gastosTurno}
          movimientos={movimientosCorte}
          ventasHoy={ventasTurnoActual}
          onAbrirModalGasto={() => {
            if (!puedeOperarCaja) return;
            setModalGastoAbierto(true);
          }}
          onVerComprobante={(uri) => setFotoComprobantePreview(uri)}
          onCerrarCaja={async () => {
            if (!puedeOperarCaja) return;
            const totalCorteNeto =
              resumenCorte.efectivoEsperado +
              resumenCorte.tarjeta +
              resumenCorte.transferencia;
            const totalVentasBrutas = ventasTurnoActual.reduce(
              (acc, v) => acc + v.total,
              0,
            );

            const snapshotCerrado: CorteCerradoSnapshot = {
              id: `corte-${Date.now()}`,
              fecha: hoy,
              horaInicio: horaInicioTurno || horaActualCorta(),
              horaCierre: horaActualCorta(),
              responsable: usuario.nombre,
              sucursal: sucursalCaja,
              fondoInicial,
              totalCorteNeto,
              totalVentasBrutas,
              efectivo: resumenCorte.efectivoEsperado,
              tarjeta: resumenCorte.tarjeta,
              transferencia: resumenCorte.transferencia,
              propinas: resumenCorte.propinas,
              totalGastos,
              gastosLista: [...gastosTurno],
              ventasLista: [...ventasTurnoActual],
            };

            setUltimoCorteCerrado(snapshotCerrado);
            try {
              await AsyncStorage.setItem(
                corteCerradoStorageKey,
                JSON.stringify(snapshotCerrado),
              );
              await AsyncStorage.removeItem(gastosStorageKey);
              await AsyncStorage.removeItem(turnoStorageKey);
              await supabase
                .from('caja_turnos_activos')
                .delete()
                .eq('sucursal', sucursalCaja);
            } catch {
              // Ignorar
            }

            setModalGastoAbierto(false);
            setModalAgregarAbierto(false);
            setCuentaAbiertaKey(null);
            setSoloProductosMostrador(false);
            setTurnoAbierto(false);
            setSubVista('CORTE_CERRADO');
          }}
          onVolverPos={() => setSubVista('POS')}
        />

        {puedeOperarCaja && (
          <BzSheet visible={modalGastoAbierto} onDismiss={() => setModalGastoAbierto(false)}>
            <RegistrarGastoSheet
              onGuardar={agregarGastoPersonalizado}
              onCancelar={() => setModalGastoAbierto(false)}
            />
          </BzSheet>
        )}

        <BzSheet
          visible={fotoComprobantePreview !== null}
          onDismiss={() => setFotoComprobantePreview(null)}
        >
          <Titulo texto="Comprobante de gasto" size={20} />
          {fotoComprobantePreview && (
            <Image
              source={{ uri: fotoComprobantePreview }}
              style={{
                width: '100%',
                height: 320,
                borderRadius: 14,
                backgroundColor: colors.BzBg,
              }}
              resizeMode="contain"
            />
          )}
          <BotonPrimario
            texto="Cerrar comprobante"
            height={46}
            onPress={() => setFotoComprobantePreview(null)}
          />
        </BzSheet>
      </>
    );
  }

  const tabsPrincipales: { id: TabCajaPrincipal; label: string }[] = [
    { id: 'COBRO', label: 'Cobro POS' },
    {
      id: 'PEDIDOS_TIENDA',
      label: pedidosPendientesCount > 0 ? `Pedidos tienda (${pedidosPendientesCount})` : 'Pedidos tienda',
    },
    { id: 'HISTORIAL', label: `Historial (${ventasTurnoActual.length})` },
  ];

  return (
    <View style={{ flex: 1 }}>
      {modoSoloLectura && (
        <View
          style={{
            marginHorizontal: 20,
            marginTop: 12,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: 12,
            backgroundColor: '#221E14',
            borderWidth: 1.5,
            borderColor: '#E2C46D',
            gap: 10,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <View style={{ flex: 1, minWidth: 200 }}>
              <Text style={{ color: '#E2C46D', fontSize: 11, fontWeight: '800', letterSpacing: 0.5 }}>
                👁️ MODO SOLO LECTURA ({esDueno ? 'DUEÑO' : 'ENCARGADO'}) · SUCURSAL {sucursalCaja.toUpperCase()}
              </Text>
              <Text style={{ color: colors.BzText, fontSize: 12, marginTop: 2 }}>
                {bloqueoCajaPor ? (
                  <>
                    Cajero en turno: <Text style={{ fontWeight: '700' }}>{bloqueoCajaPor.nombre}</Text> · Fondo:{' '}
                    <Text style={{ color: '#E2C46D', fontWeight: '700' }}>${fondoInicial}</Text>
                  </>
                ) : (
                  'Ningún cajero ha abierto turno en esta sucursal todavía.'
                )}
              </Text>
            </View>

            {esDueno && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {SUCURSALES_DISPONIBLES.map((suc) => {
                  const activa = normalizarSucursal(suc) === sucursalCaja;
                  return (
                    <Pressable
                      key={suc}
                      onPress={() => {
                        if (!activa) {
                          setCuentaAbiertaKey(null);
                          setSoloProductosMostrador(false);
                          setSucursalDuenoSel(suc);
                        }
                      }}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: activa ? '#E2C46D' : colors.BzBg,
                        borderWidth: 1,
                        borderColor: activa ? '#E2C46D' : colors.BzBorder,
                      }}
                    >
                      <Text
                        style={{
                          color: activa ? '#141416' : colors.BzText,
                          fontSize: 11.5,
                          fontWeight: '800',
                        }}
                      >
                        {suc}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 }}>
        {tabsPrincipales.map((t) => {
          const activo = tabPrincipal === t.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => setTabPrincipal(t.id)}
              style={{
                flex: 1,
                height: 38,
                borderRadius: 11,
                backgroundColor: activo ? '#F3F4F6' : colors.BzCard,
                borderWidth: 1,
                borderColor: activo ? '#F3F4F6' : colors.BzBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  color: activo ? '#0D0D0D' : colors.BzMuted,
                  fontSize: 12.5,
                  fontWeight: activo ? '700' : '600',
                }}
              >
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {tabPrincipal === 'COBRO' ? (
        cuentaAbiertaKey === null ? (
          <VistaFeedsClientesCaja
            usuario={usuario}
            sucursalNombre={sucursalCaja}
            soloLectura={modoSoloLectura}
            turnoEnVivoActivo={Boolean(bloqueoCajaPor)}
            cajeraActivaNombre={bloqueoCajaPor?.nombre}
            turnoAbierto={turnoAbierto}
            horaInicioTurno={horaInicioTurno}
            clientesEnProceso={clientesEnProceso}
            clientesEnEspera={listaEsperaSucursal}
            ordenesPorCliente={ordenesPorCliente}
            onEntrarCliente={(key) => {
              setSoloProductosMostrador(false);
              setCuentaAbiertaKey(key);
            }}
            onAbrirEscanerProductos={() => {
              if (!puedeOperarCaja) return;
              setEscanerProductosPosAbierto(true);
            }}
            onAgregarDirecto={(key) => {
              if (!puedeOperarCaja) return;
              setSoloProductosMostrador(false);
              setCuentaAbiertaKey(key);
              setModalAgregarAbierto(true);
            }}
            onAbrirModalEspera={() => {
              if (!puedeOperarCaja) return;
              setModalNuevaEsperaAbierto(true);
            }}
            onNotificarEspera={onNotificarLugarDisponible}
            onQuitarEspera={eliminarDeEspera}
            onIrCorte={() => setSubVista('CORTE')}
          />
        ) : (
          <VistaDetalleClienteCaja
            soloLectura={modoSoloLectura}
            soloProductos={esModoSoloProductos}
            turnoAbierto={turnoAbierto}
            clienteNombre={clienteOrdenNombre}
            barberoNombre={barberoOrdenNombre}
            etiquetaTurno={etiquetaTurnoOrden}
            lineas={lineasActuales}
            propinaPct={propinaPctActual}
            subtotal={subtotal}
            propinaMonto={propinaMonto}
            total={totalOrden}
            onVolverFeeds={() => {
              setCuentaAbiertaKey(null);
              setSoloProductosMostrador(false);
            }}
            onAbrirAgregar={() => {
              if (!puedeOperarCaja) return;
              setModalAgregarAbierto(true);
            }}
            onAbrirEscaner={() => {
              if (!puedeOperarCaja) return;
              setEscanerProductosPosAbierto(true);
            }}
            onCambiarPropina={(pct) => {
              if (!cuentaAbiertaKey || !puedeOperarCaja || esModoSoloProductos) return;
              setPropinasPorCliente((prev) => ({ ...prev, [cuentaAbiertaKey]: pct }));
            }}
            onQuitarLinea={quitarLineaDeCuenta}
            onIrPago={() => {
              if (!puedeOperarCaja) return;
              setEfectivoRecibido(String(totalOrden));
              setSubVista('PAGO');
            }}
          />
        )
      ) : tabPrincipal === 'PEDIDOS_TIENDA' ? (
        <VistaPedidosTiendaCaja
          pedidos={pedidosSucursal}
          productosCatalogo={catalogoProductosReales}
          sucursal={sucursalCaja}
          soloLectura={modoSoloLectura}
          turnoAbierto={turnoAbierto}
          ventasCount={ventasHoy.length}
          onConfirmarEntregaPedido={(folio, codigo) =>
            confirmarEntregaPedidoPorCodigo(folio, codigo)
          }
          onRegistrarCobro={(datosCobro) => {
            registrarCobroEnCaja(datosCobro);
          }}
          onEnviarTicketWhatsApp={async (datos) => {
            const clienteIdUnico = `BZ-${datos.clienteNombre.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || '1001'}`;
            const { cuentaActualizada, ganoPremioNuevo } = registrarSelloPorPago({
              clienteId: clienteIdUnico,
              nombreCliente: datos.clienteNombre,
            });
            await abrirWhatsAppConTicket({
              folio: datos.folio,
              sucursal: sucursalCaja,
              clienteNombre: datos.clienteNombre,
              lineas: datos.lineas,
              subtotal: datos.subtotal,
              propina: 0,
              metodo: datos.metodo,
              total: datos.total,
              cuentaSellos: cuentaActualizada,
              ganoPremio: ganoPremioNuevo,
              walletUrl: null,
            });
          }}
        />
      ) : (
        <VistaHistorialVentasDia
          ventasHoy={ventasTurnoActual}
          onIrCorte={() => setSubVista('CORTE')}
        />
      )}

      {puedeOperarCaja && (
        <>
          <BzSheet visible={modalNuevaEsperaAbierto} onDismiss={() => setModalNuevaEsperaAbierto(false)}>
            <RegistrarClienteEsperaSheet
              sucursal={sucursalCaja}
              onGuardar={(nuevo) => {
                agregarAListaEspera(nuevo);
                setModalNuevaEsperaAbierto(false);
              }}
              onCancelar={() => setModalNuevaEsperaAbierto(false)}
            />
          </BzSheet>

          <BzSheet visible={modalAgregarAbierto} onDismiss={() => setModalAgregarAbierto(false)}>
            <FlujoAgregarConceptoSheet
              soloProductos={esModoSoloProductos}
              clienteNombre={clienteOrdenNombre}
              barberoNombre={barberoOrdenNombre}
              productosCatalogo={catalogoProductosReales}
              onConfirmarConcepto={(concepto, detalle, tipo, precioUnitario, cantidad) => {
                agregarConceptoACuenta(concepto, detalle, tipo, precioUnitario, cantidad);
              }}
              onTerminarYVolverCuenta={() => setModalAgregarAbierto(false)}
            />
          </BzSheet>

          {/* Escáner exclusivo de productos para Cobro POS */}
          <BzSheet
            visible={escanerProductosPosAbierto}
            onDismiss={() => setEscanerProductosPosAbierto(false)}
          >
            <EscanerCodigoBarrasSheet
              pedidoObjetivo={null}
              productosCatalogo={catalogoProductosReales}
              onValidarCodigo={(codigo) => {
                const limpio = codigo.trim().toLowerCase();
                const productoEncontrado = catalogoProductosReales.find(
                  (p) =>
                    p.codigoBarras.toLowerCase() === limpio ||
                    p.id.toLowerCase() === limpio ||
                    p.id.slice(0, 8).toLowerCase() === limpio,
                );
                if (productoEncontrado) {
                  return { ok: true, tipo: 'PRODUCTO', producto: productoEncontrado };
                }
                return {
                  ok: false,
                  motivo: `Código "${codigo}" no coincide con ningún producto registrado.`,
                };
              }}
              onPedidoEscaneado={() => {}}
              onProductoEscaneado={(producto) => {
                setEscanerProductosPosAbierto(false);
                abrirVistaCobroSoloProductos(producto);
              }}
              onCerrar={() => setEscanerProductosPosAbierto(false)}
            />
          </BzSheet>
        </>
      )}
    </View>
  );
};

/* ============================================================================
 * PANTALLA DE SELECCIÓN DE SUCURSAL EXCLUSIVA PARA EL DUEÑO
 * ========================================================================== */

const VistaSelectorSucursalDueno: React.FC<{
  usuario: UsuarioBz;
  sucursales: string[];
  onSeleccionarSucursal: (sucursal: string) => void;
}> = ({ usuario, sucursales, onSeleccionarSucursal }) => {
  const { colors } = useBzTheme();

  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        paddingHorizontal: 24,
        maxWidth: 540,
        width: '100%',
        alignSelf: 'center',
        gap: 18,
      }}
    >
      <View style={{ gap: 6 }}>
        <Text style={{ color: '#E2C46D', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }}>
          SUPERVISIÓN DE CAJA · {usuario.nombre.toUpperCase()}
        </Text>
        <Titulo texto="¿De qué sucursal deseas ver la caja?" size={24} />
        <Text style={{ color: colors.BzMuted, fontSize: 13.5, lineHeight: 20 }}>
          Selecciona una sucursal para monitorear en tiempo real los cobros, gastos, clientes en atención y el corte del día en modo solo lectura.
        </Text>
      </View>

      <View style={{ gap: 12 }}>
        {sucursales.map((suc) => (
          <Pressable
            key={suc}
            onPress={() => onSeleccionarSucursal(suc)}
            style={({ pressed }) => [
              {
                backgroundColor: colors.BzCard,
                borderRadius: 16,
                borderWidth: 1.5,
                borderColor: '#E2C46D',
                padding: 20,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              },
              pressed && { opacity: 0.88 },
            ]}
          >
            <View style={{ gap: 3 }}>
              <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '800' }}>
                Sucursal {suc}
              </Text>
              <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
                Ver movimientos, gastos y corte en vivo
              </Text>
            </View>
            <View
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: '#E2C46D',
              }}
            >
              <Text style={{ color: '#141416', fontSize: 12.5, fontWeight: '800' }}>
                Entrar ›
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
};

/* ============================================================================
 * VISTA BLOQUEADA: CORTE DE CAJA YA CERRADO (INMUTABLE / SOLO LECTURA)
 * ========================================================================== */

const VistaCorteCerradoBloqueado: React.FC<{
  corte: CorteCerradoSnapshot;
  onVerComprobante: (uri: string) => void;
  onEmpezarNuevoTurno: () => void;
}> = ({ corte, onVerComprobante, onEmpezarNuevoTurno }) => {
  const { colors } = useBzTheme();

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 18, gap: 14, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
    >
      <View
        style={{
          backgroundColor: '#221414',
          borderRadius: 16,
          borderWidth: 1.5,
          borderColor: colors.BzDanger,
          padding: 16,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 18 }}>🔒</Text>
          <Text style={{ color: colors.BzDanger, fontSize: 13, fontWeight: '800', letterSpacing: 0.6 }}>
            CORTE DE CAJA CERRADO · SOLO LECTURA
          </Text>
        </View>
        <Text style={{ color: colors.BzText, fontSize: 13, lineHeight: 19 }}>
          Este turno ya fue cerrado a las <Text style={{ fontWeight: '700' }}>{corte.horaCierre}</Text> por{' '}
          <Text style={{ color: '#E2C46D', fontWeight: '700' }}>{corte.responsable}</Text>. Ya no es posible editar ventas, gastos ni cobros de este corte.
        </Text>
      </View>

      <Titulo texto={`Resumen cerrado · ${corte.sucursal}`} size={20} />

      <View
        style={{
          backgroundColor: colors.BzCard,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.BzBorder,
          padding: 16,
          gap: 6,
        }}
      >
        <Fila>
          <View>
            <Text style={{ color: colors.BzMuted, fontSize: 10, fontWeight: '700', letterSpacing: 1 }}>
              TOTAL FINAL ENTREGADO EN CORTE
            </Text>
            <Text style={{ color: colors.BzText, fontSize: 32, fontWeight: '800', marginTop: 2 }}>
              ${corte.totalCorteNeto}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 3 }}>
            <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
              Horario: {corte.horaInicio} - {corte.horaCierre}
            </Text>
            <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
              Ventas: +${corte.totalVentasBrutas} · Fondo: +${corte.fondoInicial}
            </Text>
            <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
              Gastos: -${corte.totalGastos}
            </Text>
          </View>
        </Fila>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <CardMetricaCaja titulo="EFECTIVO CERRADO" valor={`$${corte.efectivo}`} />
        <CardMetricaCaja titulo="TARJETA" valor={`$${corte.tarjeta}`} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <CardMetricaCaja titulo="TRANSFERENCIA" valor={`$${corte.transferencia}`} />
        <CardMetricaCaja titulo="PROPINAS" valor={`$${corte.propinas}`} />
      </View>

      <Etiqueta texto={`VENTAS REGISTRADAS EN EL CORTE (${corte.ventasLista.length})`} />
      <Tarjeta padding={12} radius={12} gap={8}>
        {corte.ventasLista.length === 0 ? (
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            No hubo ventas registradas en este corte.
          </Text>
        ) : (
          corte.ventasLista.map((v, idx) => (
            <View key={v.id} style={{ gap: 6 }}>
              {idx > 0 && <Divisor />}
              <Fila>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.BzText, fontSize: 12.5, fontWeight: '600' }}>
                    {v.hora} · {v.clienteNombre}
                  </Text>
                  <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                    #{v.folio} · {v.metodoPago}
                  </Text>
                </View>
                <Text style={{ color: colors.BzSuccess, fontSize: 13, fontWeight: '700' }}>
                  +${v.total}
                </Text>
              </Fila>
            </View>
          ))
        )}
      </Tarjeta>

      <Etiqueta texto={`GASTOS DEL CORTE (${corte.gastosLista.length})`} />
      <Tarjeta padding={12} radius={12} gap={8}>
        {corte.gastosLista.length === 0 ? (
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Sin gastos registrados en este corte.
          </Text>
        ) : (
          corte.gastosLista.map((g, idx) => (
            <View key={g.id} style={{ gap: 6 }}>
              {idx > 0 && <Divisor />}
              <Fila>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ color: colors.BzText, fontSize: 12.5, fontWeight: '600' }}>
                    {g.descripcion}
                  </Text>
                  <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                    {g.hora} · {g.registradoPor}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ color: colors.BzDanger, fontSize: 13, fontWeight: '700' }}>
                    -${g.monto}
                  </Text>
                  {g.fotoUri && (
                    <Pressable
                      onPress={() => onVerComprobante(g.fotoUri!)}
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 6,
                        backgroundColor: '#221E14',
                        borderWidth: 1,
                        borderColor: '#E2C46D',
                      }}
                    >
                      <Text style={{ color: '#E2C46D', fontSize: 10.5, fontWeight: '700' }}>
                        📷 Ver ticket
                      </Text>
                    </Pressable>
                  )}
                </View>
              </Fila>
            </View>
          ))
        )}
      </Tarjeta>

      <BotonPrimario
        texto="Empezar nuevo turno"
        height={50}
        onPress={onEmpezarNuevoTurno}
      />
    </ScrollView>
  );
};

/* ============================================================================
 * SHEET: REGISTRAR GASTO PERSONALIZADO CON DESCRIPCIÓN Y FOTO OPCIONAL
 * ========================================================================== */

const RegistrarGastoSheet: React.FC<{
  onGuardar: (gasto: { monto: number; descripcion: string; fotoUri?: string }) => void;
  onCancelar: () => void;
}> = ({ onGuardar, onCancelar }) => {
  const { colors } = useBzTheme();
  const [montoTexto, setMontoTexto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [fotoUri, setFotoUri] = useState<string | undefined>(undefined);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);

  const montoNumerico = parseInt(montoTexto.replace(/\D/g, ''), 10) || 0;
  const puedeGuardar = montoNumerico > 0 && descripcion.trim().length > 0;

  const tomarFotoComprobante = async () => {
    setErrorFoto(null);
    try {
      const permiso = await ImagePicker.requestCameraPermissionsAsync();
      if (!permiso.granted) {
        setErrorFoto('Permiso de cámara denegado. Puedes elegir una foto desde galería/archivos.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.5,
        base64: Platform.OS === 'web',
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        const uriFinal =
          asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
        setFotoUri(uriFinal);
      }
    } catch {
      setErrorFoto('No se pudo abrir la cámara en este dispositivo. Usa "Subir imagen / ticket".');
    }
  };

  const elegirImagenGaleria = async () => {
    setErrorFoto(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.5,
        base64: Platform.OS === 'web',
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        const uriFinal =
          asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
        setFotoUri(uriFinal);
      }
    } catch {
      setErrorFoto('No se pudo seleccionar la imagen.');
    }
  };

  return (
    <>
      <Titulo texto="Registrar gasto de caja" size={20} />
      <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
        Ingresa el monto exacto, en qué se gastó y adjunta foto del ticket o comprobante si cuentas con él.
      </Text>

      <Etiqueta texto="CANTIDAD GASTADA ($)" />
      <View
        style={{
          height: 48,
          borderRadius: 12,
          borderWidth: 1,
          paddingHorizontal: 14,
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.BzBg,
          borderColor: colors.BzBorder,
        }}
      >
        <Text style={{ color: '#E2C46D', fontSize: 18, fontWeight: '800', marginRight: 6 }}>$</Text>
        <TextInput
          value={montoTexto}
          onChangeText={(txt) => setMontoTexto(txt.replace(/\D/g, ''))}
          placeholder="0"
          placeholderTextColor={colors.BzMuted}
          keyboardType="numeric"
          autoFocus
          style={{
            flex: 1,
            color: colors.BzText,
            fontSize: 18,
            fontWeight: '700',
            padding: 0,
          }}
        />
      </View>

      <Etiqueta texto="DESCRIPCIÓN DEL GASTO" />
      <TextInput
        value={descripcion}
        onChangeText={setDescripcion}
        placeholder="Ej. Compra de navajas, papel cuello, agua, limpieza..."
        placeholderTextColor={colors.BzMuted}
        multiline
        style={{
          minHeight: 74,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.BzBorder,
          backgroundColor: colors.BzBg,
          color: colors.BzText,
          paddingHorizontal: 14,
          paddingVertical: 10,
          fontSize: 14,
          textAlignVertical: 'top',
        }}
      />

      <Etiqueta texto="COMPROBANTE / TICKET (OPCIONAL)" />
      {fotoUri ? (
        <View
          style={{
            borderRadius: 12,
            borderWidth: 1,
            borderColor: '#E2C46D',
            backgroundColor: colors.BzBg,
            padding: 10,
            gap: 8,
          }}
        >
          <Image
            source={{ uri: fotoUri }}
            style={{ width: '100%', height: 150, borderRadius: 8 }}
            resizeMode="cover"
          />
          <Fila>
            <Text style={{ color: colors.BzSuccess, fontSize: 12, fontWeight: '600' }}>
              ✓ Comprobante adjunto
            </Text>
            <Pressable onPress={() => setFotoUri(undefined)}>
              <Text style={{ color: colors.BzDanger, fontSize: 12, fontWeight: '700' }}>
                Quitar foto
              </Text>
            </Pressable>
          </Fila>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {Platform.OS !== 'web' && (
            <Pressable
              onPress={tomarFotoComprobante}
              style={{
                flex: 1,
                height: 44,
                borderRadius: 11,
                backgroundColor: colors.BzBg,
                borderWidth: 1,
                borderColor: colors.BzBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: colors.BzText, fontSize: 12.5, fontWeight: '600' }}>
                📷 Tomar foto
              </Text>
            </Pressable>
          )}
          <Pressable
            onPress={elegirImagenGaleria}
            style={{
              flex: 1,
              height: 44,
              borderRadius: 11,
              backgroundColor: colors.BzBg,
              borderWidth: 1,
              borderColor: colors.BzBorder,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: colors.BzText, fontSize: 12.5, fontWeight: '600' }}>
              🖼️ {Platform.OS === 'web' ? 'Adjuntar foto de ticket' : 'Elegir de galería'}
            </Text>
          </Pressable>
        </View>
      )}

      {errorFoto && (
        <Text style={{ color: colors.BzWarning, fontSize: 11.5 }}>{errorFoto}</Text>
      )}

      <BotonPrimario
        texto={montoNumerico > 0 ? `Registrar gasto · -$${montoNumerico}` : 'Registrar gasto'}
        height={48}
        disabled={!puedeGuardar}
        onPress={() =>
          onGuardar({
            monto: montoNumerico,
            descripcion: descripcion.trim(),
            fotoUri,
          })
        }
      />
      <BotonSecundario texto="Cancelar" height={44} onPress={onCancelar} />
    </>
  );
};

/* ============================================================================
 * COMPONENTE INTEGRADO: CUPÓN DE SELLOS ESTILO WALLET (AUTOCONTENIDO)
 * ========================================================================== */

const CuponSellosWalletIntegrado: React.FC<{
  clienteId: string;
  clienteNombre: string;
  sellosAcumulados: number;
  sellosParaPremio: number;
  premiosDisponibles: number;
}> = ({ clienteId, clienteNombre, sellosAcumulados, sellosParaPremio, premiosDisponibles }) => {
  const sellosActuales =
    sellosAcumulados > 0 && sellosAcumulados % sellosParaPremio === 0
      ? sellosParaPremio
      : sellosAcumulados % sellosParaPremio;

  const restantes = Math.max(0, sellosParaPremio - sellosActuales);

  return (
    <View
      style={{
        backgroundColor: '#121215',
        borderRadius: 20,
        borderWidth: 1.5,
        borderColor: '#E2C46D',
        padding: 18,
        gap: 14,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View>
          <Text style={{ color: '#E2C46D', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 }}>
            BARBERZONE PREMIA · WALLET
          </Text>
          <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '800', marginTop: 2 }}>
            {clienteNombre}
          </Text>
        </View>
        <View
          style={{
            backgroundColor: '#221E14',
            borderColor: '#E2C46D',
            borderWidth: 1,
            borderRadius: 10,
            paddingHorizontal: 10,
            paddingVertical: 5,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: '#9CA3AF', fontSize: 9, fontWeight: '700' }}>SELLOS</Text>
          <Text style={{ color: '#E2C46D', fontSize: 15, fontWeight: '800' }}>
            {sellosActuales}/{sellosParaPremio}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        {Array.from({ length: sellosParaPremio }).map((_, idx) => {
          const activo = idx < sellosActuales;
          const esUltimo = idx === sellosParaPremio - 1;
          return (
            <View
              key={idx}
              style={{
                flex: 1,
                aspectRatio: 1,
                maxWidth: 52,
                borderRadius: 26,
                backgroundColor: activo ? '#E2C46D' : '#1C1C21',
                borderWidth: 1.5,
                borderColor: activo ? '#FDE68A' : '#2E2E36',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  color: activo ? '#141416' : '#6B7280',
                  fontSize: esUltimo ? 15 : 14,
                  fontWeight: '900',
                }}
              >
                {activo ? '★' : esUltimo ? '🎁' : idx + 1}
              </Text>
            </View>
          );
        })}
      </View>

      <View
        style={{
          backgroundColor: '#19191E',
          borderRadius: 12,
          padding: 10,
          alignItems: 'center',
          borderWidth: 1,
          borderColor: '#2A2A32',
        }}
      >
        <Text style={{ color: '#D1D5DB', fontSize: 12, fontWeight: '600', textAlign: 'center' }}>
          {premiosDisponibles > 0
            ? `🎉 ¡Tienes ${premiosDisponibles} servicio(s) gratis listo(s) para canjear!`
            : `Te faltan ${restantes} visita(s) para tu corte o barba GRATIS`}
        </Text>
        <Text style={{ color: '#9CA3AF', fontSize: 10, marginTop: 4, letterSpacing: 1.5 }}>
          CÓDIGO CLIENTE: {clienteId}
        </Text>
      </View>
    </View>
  );
};

/* ============================================================================
 * PANTALLA 1: COBRO POS (INTACTA PARA TUS CLIENTES EN CORTE Y ESPERA)
 * ========================================================================== */

const VistaFeedsClientesCaja: React.FC<{
  usuario: UsuarioBz;
  sucursalNombre: string;
  soloLectura?: boolean;
  turnoEnVivoActivo?: boolean;
  cajeraActivaNombre?: string;
  turnoAbierto: boolean;
  horaInicioTurno: string;
  clientesEnProceso: CitaEquipo[];
  clientesEnEspera: ClienteEnEspera[];
  ordenesPorCliente: Record<string, LineaOrden[]>;
  onEntrarCliente: (key: string) => void;
  onAbrirEscanerProductos: () => void;
  onAgregarDirecto: (key: string) => void;
  onAbrirModalEspera: () => void;
  onNotificarEspera: (cliente: ClienteEnEspera) => void;
  onQuitarEspera: (id: string) => void;
  onIrCorte: () => void;
}> = ({
  usuario,
  sucursalNombre,
  soloLectura = false,
  turnoEnVivoActivo = false,
  cajeraActivaNombre,
  turnoAbierto,
  horaInicioTurno,
  clientesEnProceso,
  clientesEnEspera,
  ordenesPorCliente,
  onEntrarCliente,
  onAbrirEscanerProductos,
  onAgregarDirecto,
  onAbrirModalEspera,
  onNotificarEspera,
  onQuitarEspera,
  onIrCorte,
}) => {
  const { colors } = useBzTheme();
  const extrasMostrador = ordenesPorCliente['MOSTRADOR'] ?? [];
  const totalMostrador = extrasMostrador.reduce((a, l) => a + l.precio * l.cantidad, 0);

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 14, gap: 14, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ color: colors.BzText, fontSize: 22, fontWeight: '700' }}>
              Caja · {sucursalNombre}
            </Text>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderRadius: 999,
                backgroundColor: soloLectura ? '#221E14' : '#132419',
                borderWidth: 1,
                borderColor: soloLectura ? '#E2C46D' : '#265936',
              }}
            >
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: soloLectura
                    ? turnoEnVivoActivo
                      ? colors.BzSuccess
                      : colors.BzWarning
                    : colors.BzSuccess,
                }}
              />
              <Text
                style={{
                  color: soloLectura ? '#E2C46D' : colors.BzSuccess,
                  fontSize: 10.5,
                  fontWeight: '700',
                }}
              >
                {soloLectura
                  ? turnoEnVivoActivo
                    ? `En vivo: ${cajeraActivaNombre ?? 'Cajero'} (Solo lectura)`
                    : 'Sin turno abierto en esta sucursal'
                  : `En turno: ${usuario.nombre} ${horaInicioTurno ? `(${horaInicioTurno})` : ''}`}
              </Text>
            </View>
          </View>
          <Text style={{ color: colors.BzMuted, fontSize: 12, marginTop: 2 }}>
            {soloLectura
              ? 'Selecciona un cliente para auditar su cuenta en tiempo real (sin permisos de edición)'
              : 'Selecciona un cliente para ver su servicio, agregar productos o cobrar'}
          </Text>
        </View>

        <Pressable
          onPress={onIrCorte}
          style={{
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: '#E2C46D',
            backgroundColor: '#221E14',
          }}
        >
          <Text style={{ color: '#E2C46D', fontSize: 12, fontWeight: '700' }}>
            {soloLectura ? 'Ver corte en vivo' : 'Corte de caja'}
          </Text>
        </Pressable>
      </View>

      {!turnoAbierto && !soloLectura && (
        <Tarjeta padding={14} radius={14} gap={4}>
          <Text style={{ color: colors.BzWarning, fontSize: 13, fontWeight: '700' }}>
            Turno cerrado
          </Text>
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Presiona "Empezar turno" para poder registrar cobros.
          </Text>
        </Tarjeta>
      )}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <Text
          style={{
            color: colors.BzMuted,
            fontSize: 11,
            fontWeight: '700',
            letterSpacing: 0.8,
          }}
        >
          CLIENTES EN ATENCIÓN ({clientesEnProceso.length})
        </Text>

        {!soloLectura && (
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pressable
              onPress={onAbrirEscanerProductos}
              style={{
                paddingHorizontal: 13,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: colors.BzCard,
                borderWidth: 1.5,
                borderColor: '#E2C46D',
              }}
            >
              <Text style={{ color: '#E2C46D', fontSize: 12, fontWeight: '800' }}>
                📷 Escanear producto
              </Text>
            </Pressable>

            <Pressable
              onPress={() => onEntrarCliente('MOSTRADOR')}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: '#E2C46D',
              }}
            >
              <Text style={{ color: '#141416', fontSize: 12, fontWeight: '800' }}>
                + Venta mostrador{extrasMostrador.length > 0 ? ` ($${totalMostrador})` : ''}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {clientesEnProceso.length === 0 ? (
        <Tarjeta padding={20} radius={16} gap={6}>
          <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '700' }}>
            No hay clientes en corte en {sucursalNombre}
          </Text>
          <Text style={{ color: colors.BzMuted, fontSize: 12.5, lineHeight: 18 }}>
            Cuando un barbero inicie un servicio o lo marque como listo para cobrar, aparecerá aquí.
          </Text>
        </Tarjeta>
      ) : (
        <View style={{ gap: 12 }}>
          {clientesEnProceso.map((cita) => {
            const listaCobro = cita.estado === 'POR_COBRAR';
            const lineasCliente = ordenesPorCliente[cita.id] ?? [
              {
                id: 1,
                concepto: cita.servicio,
                detalle: cita.barberoNombre,
                tipo: 'Servicio' as const,
                precio: cita.precio,
                cantidad: 1,
              },
            ];
            const extrasCount = Math.max(0, lineasCliente.length - 1);
            const totalAcumulado = lineasCliente.reduce((acc, l) => acc + l.precio * l.cantidad, 0);
            const iniciales = cita.clienteNombre
              .split(' ')
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() ?? '')
              .join('');

            return (
              <Pressable
                key={cita.id}
                onPress={() => onEntrarCliente(cita.id)}
                style={({ pressed }) => [
                  styles.atencionCardHorizontal,
                  {
                    backgroundColor: colors.BzCard,
                    borderColor: listaCobro ? colors.BzSuccess : '#3E351D',
                  },
                  pressed && { opacity: 0.94 },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 3.5,
                      borderRadius: 999,
                      backgroundColor: '#1E1A10',
                      borderWidth: 1,
                      borderColor: listaCobro ? colors.BzSuccess : '#5C4D24',
                    }}
                  >
                    <Text
                      style={{
                        color: listaCobro ? colors.BzSuccess : '#E2C46D',
                        fontSize: 10.5,
                        fontWeight: '800',
                        letterSpacing: 0.5,
                      }}
                    >
                      {listaCobro ? '● LISTO PARA COBRAR' : '● EN CORTE'}
                    </Text>
                  </View>

                  <Text style={{ color: colors.BzMuted, fontSize: 12, fontWeight: '600' }}>
                    {cita.horaTexto}
                  </Text>
                </View>

                <View style={styles.atencionBodyRow}>
                  <View style={styles.atencionColCliente}>
                    <View
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 24,
                        backgroundColor: '#161512',
                        borderWidth: 1.5,
                        borderColor: '#9C833E',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: '#E2C46D', fontSize: 17, fontWeight: '700' }}>
                        {iniciales || 'BZ'}
                      </Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '700' }} numberOfLines={1}>
                        {cita.clienteNombre}
                      </Text>
                      <Text style={{ color: colors.BzMuted, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                        Atiende:{' '}
                        <Text style={{ color: '#E2C46D', fontWeight: '700' }}>{cita.barberoNombre}</Text>
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.atencionColServicio, { borderLeftColor: colors.BzBorder }]}>
                    <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>
                      {cita.servicio}
                    </Text>
                    <Text style={{ color: colors.BzMuted, fontSize: 11.5, marginTop: 2 }}>
                      {extrasCount > 0
                        ? `+ ${extrasCount} ${extrasCount === 1 ? 'concepto extra agregado' : 'conceptos extras agregados'}`
                        : 'Sin productos o servicios extras aún'}
                    </Text>

                    {!soloLectura && (
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation?.();
                          onAgregarDirecto(cita.id);
                        }}
                        style={{
                          alignSelf: 'flex-start',
                          marginTop: 8,
                          paddingHorizontal: 11,
                          paddingVertical: 5,
                          borderRadius: 8,
                          backgroundColor: colors.BzBg,
                          borderWidth: 1,
                          borderColor: colors.BzBorder,
                        }}
                      >
                        <Text style={{ color: colors.BzMuted, fontSize: 11, fontWeight: '600' }}>
                          + Agregar producto
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  <View style={[styles.atencionColTotal, { borderLeftColor: colors.BzBorder }]}>
                    <View>
                      <Text
                        style={{
                          color: colors.BzMuted,
                          fontSize: 10,
                          fontWeight: '700',
                          letterSpacing: 0.8,
                        }}
                      >
                        CUENTA ACTUAL
                      </Text>
                      <Text style={{ color: colors.BzText, fontSize: 25, fontWeight: '800', marginTop: 1 }}>
                        ${totalAcumulado}
                      </Text>
                    </View>

                    <View
                      style={{
                        paddingHorizontal: 16,
                        paddingVertical: 10,
                        borderRadius: 11,
                        backgroundColor: soloLectura
                          ? colors.BzBg
                          : listaCobro
                          ? '#E2C46D'
                          : '#F3F4F6',
                        borderWidth: soloLectura ? 1 : 0,
                        borderColor: colors.BzBorder,
                      }}
                    >
                      <Text
                        style={{
                          color: soloLectura ? colors.BzText : '#0D0D0D',
                          fontSize: 12,
                          fontWeight: '800',
                        }}
                      >
                        {soloLectura ? 'Ver detalle ›' : 'Abrir cuenta ›'}
                      </Text>
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginTop: 4,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: colors.BzMuted,
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.8,
            }}
          >
            EN ESPERA DE LUGAR ({clientesEnEspera.length})
          </Text>
          <Text style={{ color: colors.BzMuted, fontSize: 11.5, marginTop: 2 }}>
            Clientes esperando turno mientras dan una vuelta o toman un café
          </Text>
        </View>

        {!soloLectura && (
          <Pressable
            onPress={onAbrirModalEspera}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8.5,
              borderRadius: 10,
              backgroundColor: '#E2C46D',
            }}
          >
            <Text style={{ color: '#141416', fontSize: 12, fontWeight: '800' }}>
              + Anotar en espera
            </Text>
          </Pressable>
        )}
      </View>

      {clientesEnEspera.length === 0 ? (
        <Tarjeta padding={16} radius={14} gap={4}>
          <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '600' }}>
            No hay clientes en espera fuera del local
          </Text>
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Si todos los barberos están ocupados y un cliente sale a hacer un mandado, anótalo aquí para avisarle cuando se desocupe un lugar.
          </Text>
        </Tarjeta>
      ) : (
        <View style={styles.esperaGrid}>
          {clientesEnEspera.map((esp) => {
            const inicialesEsp = esp.nombre
              .split(' ')
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() ?? '')
              .join('');

            return (
              <View
                key={esp.id}
                style={[
                  styles.esperaCardItem,
                  {
                    backgroundColor: colors.BzCard,
                    borderColor: esp.notificado ? colors.BzSuccess : colors.BzBorder,
                    borderWidth: esp.notificado ? 1.5 : 1,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 3.5,
                      borderRadius: 999,
                      backgroundColor: '#1E1A10',
                      borderWidth: 1,
                      borderColor: esp.notificado ? colors.BzSuccess : '#5C4D24',
                    }}
                  >
                    <Text
                      style={{
                        color: esp.notificado ? colors.BzSuccess : '#E2C46D',
                        fontSize: 10,
                        fontWeight: '800',
                        letterSpacing: 0.4,
                      }}
                    >
                      {esp.notificado
                        ? `✓ AVISO ENVIADO (${esp.horaNotificacion ?? ''})`
                        : `⏳ ESPERA ~${esp.tiempoEstMin ?? 30} MIN`}
                    </Text>
                  </View>

                  <Text style={{ color: colors.BzMuted, fontSize: 11.5 }}>
                    Llegó {esp.anotadoEn}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2 }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: colors.BzBg,
                      borderWidth: 1,
                      borderColor: colors.BzBorder,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: colors.BzMuted, fontSize: 12, fontWeight: '700' }}>
                      {inicialesEsp || 'BZ'}
                    </Text>
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '700' }} numberOfLines={1}>
                      {esp.nombre}
                    </Text>
                    <Text style={{ color: colors.BzMuted, fontSize: 11.5, marginTop: 1.5 }} numberOfLines={1}>
                      {esp.telefono ? `WhatsApp: ${esp.telefono} · ` : ''}Busca:{' '}
                      <Text style={{ color: colors.BzText, fontWeight: '700' }}>{esp.servicio}</Text>
                    </Text>
                  </View>
                </View>

                {!soloLectura && (
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                    <Pressable
                      onPress={() => onNotificarEspera(esp)}
                      style={({ pressed }) => [
                        {
                          flex: 1,
                          height: 42,
                          borderRadius: 11,
                          backgroundColor: esp.notificado ? colors.BzBg : '#E2C46D',
                          borderWidth: esp.notificado ? 1.5 : 0,
                          borderColor: colors.BzSuccess,
                          alignItems: 'center',
                          justifyContent: 'center',
                          paddingHorizontal: 12,
                        },
                        pressed && { opacity: 0.88 },
                      ]}
                    >
                      <Text
                        style={{
                          color: esp.notificado ? colors.BzSuccess : '#141416',
                          fontSize: 12.5,
                          fontWeight: '800',
                        }}
                        numberOfLines={1}
                      >
                        {esp.notificado ? 'Volver a avisar por WhatsApp' : 'Avisar lugar disponible'}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => onQuitarEspera(esp.id)}
                      style={{
                        height: 42,
                        paddingHorizontal: 16,
                        borderRadius: 11,
                        backgroundColor: colors.BzBg,
                        borderWidth: 1,
                        borderColor: colors.BzBorder,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: colors.BzText, fontSize: 12, fontWeight: '700' }}>
                        Ya pasó ✓
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
};

/* ============================================================================
 * SHEET: REGISTRAR CLIENTE EN ESPERA FUERA DEL LOCAL
 * ========================================================================== */

const RegistrarClienteEsperaSheet: React.FC<{
  sucursal: string;
  onGuardar: (cliente: Omit<ClienteEnEspera, 'id' | 'anotadoEn'>) => void;
  onCancelar: () => void;
}> = ({ sucursal, onGuardar, onCancelar }) => {
  const { colors } = useBzTheme();
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [servicioSel, setServicioSel] = useState('Corte de pelo');
  const [tiempoSel, setTiempoSel] = useState(35);

  const puedeGuardar = nombre.trim().length > 0 && telefono.trim().length >= 7;

  return (
    <>
      <Titulo texto="Anotar cliente en espera" size={20} />
      <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
        Para clientes que salieron a un mandado o café y recibirán aviso por WhatsApp cuando haya silla disponible.
      </Text>

      <TextInput
        value={nombre}
        onChangeText={setNombre}
        placeholder="Nombre del cliente (ej. Jovan)"
        placeholderTextColor={colors.BzMuted}
        style={[
          styles.inputCodigo,
          { color: colors.BzText, backgroundColor: colors.BzBg, borderColor: colors.BzBorder, letterSpacing: 0 },
        ]}
      />

      <TextInput
        value={telefono}
        onChangeText={setTelefono}
        placeholder="Teléfono / WhatsApp (10 dígitos)"
        placeholderTextColor={colors.BzMuted}
        keyboardType="phone-pad"
        style={[
          styles.inputCodigo,
          { color: colors.BzText, backgroundColor: colors.BzBg, borderColor: colors.BzBorder, letterSpacing: 0 },
        ]}
      />

      <Etiqueta texto="SERVICIO QUE SOLICITA" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {CATALOGO_SERVICIOS_CAJA.slice(0, 5).map((s) => (
          <ChipTexto
            key={s.id}
            texto={s.nombre}
            size={11}
            padH={12}
            padV={7}
            inactivoBg="bg"
            activo={servicioSel === s.nombre}
            onPress={() => setServicioSel(s.nombre)}
          />
        ))}
      </ScrollView>

      <Etiqueta texto="TIEMPO ESTIMADO DE ESPERA" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[20, 30, 35, 40, 50].map((min) => (
          <ChipTexto
            key={min}
            texto={`${min} min`}
            size={11}
            padH={4}
            padV={7}
            centrado
            inactivoBg="bg"
            style={{ flex: 1 }}
            activo={tiempoSel === min}
            onPress={() => setTiempoSel(min)}
          />
        ))}
      </View>

      <BotonPrimario
        texto="Guardar en lista de espera"
        height={48}
        disabled={!puedeGuardar}
        onPress={() => {
          onGuardar({
            nombre: nombre.trim(),
            telefono: telefono.trim(),
            servicio: servicioSel,
            tiempoEstMin: tiempoSel,
            sucursal,
            notificado: false,
          });
        }}
      />
      <BotonSecundario texto="Cancelar" height={44} onPress={onCancelar} />
    </>
  );
};

/* ============================================================================
 * PANTALLA 2: DETALLE DEL CLIENTE EN COBRO POS
 * ========================================================================== */

const VistaDetalleClienteCaja: React.FC<{
  soloLectura?: boolean;
  soloProductos?: boolean;
  turnoAbierto: boolean;
  clienteNombre: string;
  barberoNombre?: string;
  etiquetaTurno: string;
  lineas: LineaOrden[];
  propinaPct: number;
  subtotal: number;
  propinaMonto: number;
  total: number;
  onVolverFeeds: () => void;
  onAbrirAgregar: () => void;
  onAbrirEscaner: () => void;
  onCambiarPropina: (p: number) => void;
  onQuitarLinea: (id: number) => void;
  onIrPago: () => void;
}> = ({
  soloLectura = false,
  soloProductos = false,
  turnoAbierto,
  clienteNombre,
  barberoNombre,
  etiquetaTurno,
  lineas,
  propinaPct,
  subtotal,
  propinaMonto,
  total,
  onVolverFeeds,
  onAbrirAgregar,
  onAbrirEscaner,
  onCambiarPropina,
  onQuitarLinea,
  onIrPago,
}) => {
  const { colors } = useBzTheme();
  const puedeCobrar = lineas.length > 0 && turnoAbierto && !soloLectura;

  const serviciosCuenta = lineas.filter((l) => l.tipo === 'Servicio');
  const productosCuenta = lineas.filter((l) => l.tipo === 'Producto');

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 14, gap: 14, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
    >
      <Volver onPress={onVolverFeeds} texto="‹ Volver a clientes en caja" />

      <Tarjeta padding={16} radius={16} gap={6}>
        <Fila>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#E2C46D', fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>
              {soloLectura
                ? 'CUENTA DEL CLIENTE (SOLO LECTURA)'
                : soloProductos
                ? 'VENTA DE PRODUCTOS EN CAJA'
                : 'CUENTA DEL CLIENTE'}
            </Text>
            <Titulo texto={clienteNombre} size={24} />
          </View>
          {barberoNombre && !soloProductos && (
            <View
              style={{
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 12,
                backgroundColor: colors.BzBg,
                borderWidth: 1,
                borderColor: colors.BzBorder,
              }}
            >
              <Text style={{ color: colors.BzMuted, fontSize: 10 }}>BARBERO</Text>
              <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '700' }}>
                {barberoNombre}
              </Text>
            </View>
          )}
        </Fila>
        <Text style={{ color: colors.BzMuted, fontSize: 12 }}>{etiquetaTurno}</Text>
      </Tarjeta>

      {!soloLectura && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            onPress={onAbrirAgregar}
            style={({ pressed }) => [
              {
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                paddingVertical: 15,
                paddingHorizontal: 14,
                borderRadius: 14,
                backgroundColor: colors.BzCard,
                borderWidth: 1.5,
                borderColor: '#E2C46D',
              },
              pressed && { opacity: 0.88 },
            ]}
          >
            <Text style={{ color: '#E2C46D', fontSize: 18, fontWeight: '800' }}>+</Text>
            <Text style={{ color: colors.BzText, fontSize: 14.5, fontWeight: '700' }}>
              {soloProductos ? 'Agregar producto' : 'Agregar producto o servicio'}
            </Text>
          </Pressable>

          {soloProductos && (
            <Pressable
              onPress={onAbrirEscaner}
              style={({ pressed }) => [
                {
                  paddingVertical: 15,
                  paddingHorizontal: 16,
                  borderRadius: 14,
                  backgroundColor: '#221E14',
                  borderWidth: 1.5,
                  borderColor: '#E2C46D',
                  alignItems: 'center',
                  justifyContent: 'center',
                },
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text style={{ color: '#E2C46D', fontSize: 13, fontWeight: '800' }}>
                📷 Escanear
              </Text>
            </Pressable>
          )}
        </View>
      )}

      <Tarjeta padding={16} radius={16} gap={12}>
        <Fila>
          <Etiqueta
            texto={
              soloProductos
                ? `PRODUCTOS EN VENTA (${productosCuenta.length})`
                : `CONCEPTOS EN CUENTA (${lineas.length})`
            }
          />
          <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
            {soloProductos
              ? `${productosCuenta.reduce((s, p) => s + p.cantidad, 0)} pzas`
              : `${serviciosCuenta.length} serv. · ${productosCuenta.length} prod.`}
          </Text>
        </Fila>

        {lineas.length === 0 ? (
          <Text style={{ color: colors.BzMuted, fontSize: 13, paddingVertical: 8 }}>
            {soloProductos
              ? 'Aún no hay productos agregados. Escanea o busca un producto para cobrar.'
              : 'Aún no hay servicios ni productos agregados.'}
          </Text>
        ) : (
          lineas.map((item, idx) => (
            <View key={item.id} style={{ gap: 10 }}>
              {idx > 0 && <Divisor />}
              <Fila>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                        backgroundColor: colors.BzBg,
                        borderWidth: 1,
                        borderColor: item.tipo === 'Servicio' ? '#E2C46D' : colors.BzSuccess,
                      }}
                    >
                      <Text
                        style={{
                          color: item.tipo === 'Servicio' ? '#E2C46D' : colors.BzSuccess,
                          fontSize: 9,
                          fontWeight: '800',
                        }}
                      >
                        {item.tipo.toUpperCase()}
                      </Text>
                    </View>
                    <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '600', flexShrink: 1 }}>
                      {item.cantidad > 1 ? `${item.cantidad} × ` : ''}
                      {item.concepto}
                    </Text>
                  </View>
                  <Text style={{ color: colors.BzMuted, fontSize: 11, marginTop: 3 }}>
                    {item.detalle}
                    {item.cantidad > 1 ? ` ($${item.precio} c/u)` : ''}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '700' }}>
                    ${item.precio * item.cantidad}
                  </Text>
                  {!soloLectura && (
                    <Pressable onPress={() => onQuitarLinea(item.id)} hitSlop={8}>
                      <Text style={{ color: colors.BzDanger, fontSize: 14, fontWeight: '700' }}>✕</Text>
                    </Pressable>
                  )}
                </View>
              </Fila>
            </View>
          ))
        )}
      </Tarjeta>

      <Tarjeta padding={16} radius={16} gap={10}>
        <Fila>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Subtotal</Text>
          <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '600' }}>${subtotal}</Text>
        </Fila>
        {!soloLectura && !soloProductos && (
          <Fila>
            <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Propina barbero</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[0, 10, 15, 20].map((pct) => (
                <ChipTexto
                  key={pct}
                  texto={`${pct}%`}
                  size={11}
                  padH={10}
                  padV={5}
                  inactivoBg="bg"
                  activo={propinaPct === pct}
                  onPress={() => onCambiarPropina(pct)}
                />
              ))}
            </View>
          </Fila>
        )}
        {!soloProductos && (
          <Fila>
            <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Monto propina</Text>
            <Text style={{ color: colors.BzSuccess, fontSize: 13, fontWeight: '600' }}>${propinaMonto}</Text>
          </Fila>
        )}
        <Divisor />
        <Fila>
          <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '700' }}>
            {soloProductos ? 'Total productos' : 'Total a pagar'}
          </Text>
          <Text style={{ color: colors.BzText, fontSize: 28, fontWeight: '700' }}>${total}</Text>
        </Fila>
      </Tarjeta>

      {!soloLectura && (
        <BotonPrimario
          texto={
            turnoAbierto
              ? soloProductos
                ? `Cobrar productos · $${total}`
                : `Continuar al cobro · $${total}`
              : 'Empezar turno para cobrar'
          }
          height={52}
          disabled={!puedeCobrar}
          onPress={onIrPago}
        />
      )}
    </ScrollView>
  );
};

/* ============================================================================
 * MODAL GUIADO: ELEGIR SERVICIO O PRODUCTO
 * ========================================================================== */

const FlujoAgregarConceptoSheet: React.FC<{
  soloProductos?: boolean;
  clienteNombre: string;
  barberoNombre?: string;
  productosCatalogo: ProductoCatalogoCaja[];
  onConfirmarConcepto: (
    concepto: string,
    detalle: string,
    tipo: 'Servicio' | 'Producto',
    precioUnitario: number,
    cantidad: number,
  ) => void;
  onTerminarYVolverCuenta: () => void;
}> = ({
  soloProductos = false,
  clienteNombre,
  barberoNombre,
  productosCatalogo,
  onConfirmarConcepto,
  onTerminarYVolverCuenta,
}) => {
  const { colors } = useBzTheme();
  const [paso, setPaso] = useState<PasoModalAgregar>(
    soloProductos ? 'BUSCAR_PRODUCTO' : 'ELEGIR_TIPO',
  );

  const [busquedaProd, setBusquedaProd] = useState('');
  const [productoSel, setProductoSel] = useState<ProductoCatalogoCaja | null>(null);
  const [cantidadProd, setCantidadProd] = useState(1);
  const [ultimoAgregadoTexto, setUltimoAgregadoTexto] = useState('');

  const productosFiltrados = useMemo(() => {
    const q = busquedaProd.trim().toLowerCase();
    if (!q) return productosCatalogo;
    return productosCatalogo.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        p.codigoBarras.toLowerCase().includes(q) ||
        p.desc.toLowerCase().includes(q),
    );
  }, [busquedaProd, productosCatalogo]);

  if (paso === 'ELEGIR_TIPO' && !soloProductos) {
    return (
      <>
        <Titulo texto="¿Qué deseas agregar?" size={22} />
        <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
          Se sumará a la cuenta de <Text style={{ color: colors.BzText, fontWeight: '700' }}>{clienteNombre}</Text>
        </Text>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
          <Pressable
            onPress={() => setPaso('LISTA_SERVICIOS')}
            style={({ pressed }) => [
              {
                flex: 1,
                padding: 18,
                borderRadius: 16,
                backgroundColor: colors.BzBg,
                borderWidth: 1.5,
                borderColor: '#E2C46D',
                alignItems: 'center',
                gap: 8,
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={{ fontSize: 28 }}>✂️</Text>
            <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '800' }}>Servicio</Text>
            <Text style={{ color: colors.BzMuted, fontSize: 11, textAlign: 'center' }}>
              Cortes, barba, ceja, rituales y más
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setProductoSel(null);
              setCantidadProd(1);
              setBusquedaProd('');
              setPaso('BUSCAR_PRODUCTO');
            }}
            style={({ pressed }) => [
              {
                flex: 1,
                padding: 18,
                borderRadius: 16,
                backgroundColor: colors.BzBg,
                borderWidth: 1.5,
                borderColor: colors.BzSuccess,
                alignItems: 'center',
                gap: 8,
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={{ fontSize: 28 }}>🧴</Text>
            <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '800' }}>Producto</Text>
            <Text style={{ color: colors.BzMuted, fontSize: 11, textAlign: 'center' }}>
              Buscar por nombre o código
            </Text>
          </Pressable>
        </View>

        <BotonSecundario texto="Cancelar" height={44} onPress={onTerminarYVolverCuenta} />
      </>
    );
  }

  if (paso === 'LISTA_SERVICIOS' && !soloProductos) {
    return (
      <>
        <Fila>
          <Pressable onPress={() => setPaso('ELEGIR_TIPO')}>
            <Text style={{ color: '#E2C46D', fontSize: 13, fontWeight: '700' }}>‹ Cambiar tipo</Text>
          </Pressable>
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>Servicios disponibles</Text>
        </Fila>

        <Titulo texto="Selecciona un servicio" size={20} />

        <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 8 }}>
          {CATALOGO_SERVICIOS_CAJA.map((srv) => (
            <Pressable
              key={srv.id}
              onPress={() => {
                onConfirmarConcepto(
                  srv.nombre,
                  barberoNombre ? `${barberoNombre} · ${srv.duracion}` : srv.duracion,
                  'Servicio',
                  srv.precio,
                  1,
                );
                setUltimoAgregadoTexto(`${srv.nombre} ($${srv.precio})`);
                setPaso('PREGUNTAR_MAS');
              }}
              style={({ pressed }) => [
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 14,
                  borderRadius: 12,
                  backgroundColor: colors.BzBg,
                  borderWidth: 1,
                  borderColor: colors.BzBorder,
                },
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '700' }}>
                  {srv.nombre}
                </Text>
                <Text style={{ color: colors.BzMuted, fontSize: 11, marginTop: 2 }}>
                  Duración: {srv.duracion}
                </Text>
              </View>
              <View
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: '#E2C46D',
                }}
              >
                <Text style={{ color: '#141416', fontSize: 13, fontWeight: '800' }}>
                  + ${srv.precio}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>

        <BotonSecundario texto="Volver a la cuenta" height={44} onPress={onTerminarYVolverCuenta} />
      </>
    );
  }

  if (paso === 'BUSCAR_PRODUCTO') {
    return (
      <>
        <Fila>
          {!soloProductos ? (
            <Pressable onPress={() => setPaso('ELEGIR_TIPO')}>
              <Text style={{ color: '#E2C46D', fontSize: 13, fontWeight: '700' }}>‹ Cambiar tipo</Text>
            </Pressable>
          ) : (
            <Text style={{ color: '#E2C46D', fontSize: 12, fontWeight: '700' }}>PRODUCTOS</Text>
          )}
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>Tienda / Inventario</Text>
        </Fila>

        <Titulo texto="Agregar producto" size={20} />

        <TextInput
          value={busquedaProd}
          onChangeText={(txt) => {
            setBusquedaProd(txt);
            const matchCodigo = productosCatalogo.find(
              (p) => p.codigoBarras.toLowerCase() === txt.trim().toLowerCase(),
            );
            if (matchCodigo) {
              setProductoSel(matchCodigo);
              setCantidadProd(1);
            }
          }}
          placeholder="Escanea código de barras o escribe el nombre..."
          placeholderTextColor={colors.BzMuted}
          autoFocus
          style={[
            styles.inputCodigo,
            {
              color: colors.BzText,
              backgroundColor: colors.BzBg,
              borderColor: '#E2C46D',
              letterSpacing: 0,
              fontWeight: '500',
            },
          ]}
        />

        <ScrollView style={{ maxHeight: productoSel ? 185 : 270 }} contentContainerStyle={{ gap: 8 }}>
          {productosCatalogo.length === 0 ? (
            <Text style={{ color: colors.BzMuted, fontSize: 13, textAlign: 'center', paddingVertical: 16 }}>
              No hay productos registrados en el inventario todavía.
            </Text>
          ) : productosFiltrados.length === 0 ? (
            <Text style={{ color: colors.BzMuted, fontSize: 13, textAlign: 'center', paddingVertical: 16 }}>
              No se encontró ningún producto con "{busquedaProd}".
            </Text>
          ) : (
            productosFiltrados.map((prod) => {
              const elegido = productoSel?.id === prod.id;
              return (
                <Pressable
                  key={prod.id}
                  onPress={() => {
                    setProductoSel(prod);
                    setCantidadProd(1);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: 12,
                    borderRadius: 12,
                    backgroundColor: colors.BzBg,
                    borderWidth: elegido ? 1.5 : 1,
                    borderColor: elegido ? '#E2C46D' : colors.BzBorder,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '700' }}>
                      {prod.nombre}
                    </Text>
                    <Text style={{ color: colors.BzMuted, fontSize: 11, marginTop: 1 }}>
                      {prod.desc} · Cód: {prod.codigoBarras}
                    </Text>
                  </View>
                  <Text style={{ color: '#E2C46D', fontSize: 14, fontWeight: '800' }}>
                    ${prod.precio}
                  </Text>
                </Pressable>
              );
            })
          )}
        </ScrollView>

        {productoSel && (
          <View
            style={{
              padding: 14,
              borderRadius: 14,
              backgroundColor: colors.BzBg,
              borderWidth: 1.5,
              borderColor: '#E2C46D',
              gap: 12,
            }}
          >
            <Fila>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.BzMuted, fontSize: 10, fontWeight: '700' }}>
                  PRODUCTO SELECCIONADO
                </Text>
                <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '700' }}>
                  {productoSel.nombre}
                </Text>
              </View>
              <Text style={{ color: colors.BzSuccess, fontSize: 16, fontWeight: '800' }}>
                ${productoSel.precio * cantidadProd}
              </Text>
            </Fila>

            <Fila>
              <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
                ¿Cuántos desea agregar?
              </Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable
                  onPress={() => setCantidadProd((c) => Math.max(1, c - 1))}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: colors.BzCard,
                    borderWidth: 1,
                    borderColor: colors.BzBorder,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '700' }}>−</Text>
                </Pressable>

                <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '800', minWidth: 24, textAlign: 'center' }}>
                  {cantidadProd}
                </Text>

                <Pressable
                  onPress={() => setCantidadProd((c) => c + 1)}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: colors.BzCard,
                    borderWidth: 1,
                    borderColor: colors.BzBorder,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '700' }}>+</Text>
                </Pressable>
              </View>
            </Fila>

            <BotonPrimario
              texto={`Confirmar (${cantidadProd} × $${productoSel.precio})`}
              height={46}
              onPress={() => {
                onConfirmarConcepto(
                  productoSel.nombre,
                  productoSel.desc,
                  'Producto',
                  productoSel.precio,
                  cantidadProd,
                );
                setUltimoAgregadoTexto(
                  `${cantidadProd} × ${productoSel.nombre} ($${productoSel.precio * cantidadProd})`,
                );
                setPaso('PREGUNTAR_MAS');
              }}
            />
          </View>
        )}

        <BotonSecundario texto="Cancelar" height={42} onPress={onTerminarYVolverCuenta} />
      </>
    );
  }

  return (
    <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: colors.BzBg,
          borderWidth: 1.5,
          borderColor: colors.BzSuccess,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: colors.BzSuccess, fontSize: 24, fontWeight: '800' }}>✓</Text>
      </View>

      <Titulo texto="Agregado a la cuenta" size={20} />
      <Text style={{ color: '#E2C46D', fontSize: 14, fontWeight: '700', textAlign: 'center' }}>
        {ultimoAgregadoTexto}
      </Text>

      <Divisor />

      <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '600', textAlign: 'center' }}>
        {soloProductos ? '¿Deseas agregar más productos?' : '¿Deseas agregar más cosas?'}
      </Text>

      <View style={{ flexDirection: 'row', gap: 10, width: '100%', marginTop: 4 }}>
        <View style={{ flex: 1 }}>
          <BotonSecundario
            texto="Sí, agregar más"
            height={48}
            onPress={() => {
              setProductoSel(null);
              setCantidadProd(1);
              setBusquedaProd('');
              setPaso(soloProductos ? 'BUSCAR_PRODUCTO' : 'ELEGIR_TIPO');
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <BotonPrimario
            texto="No, ver cuenta"
            height={48}
            onPress={onTerminarYVolverCuenta}
          />
        </View>
      </View>
    </View>
  );
};

/* ---------- Historial de Ventas del Turno ---------- */

const VistaHistorialVentasDia: React.FC<{
  ventasHoy: VentaDiaRegistro[];
  onIrCorte: () => void;
}> = ({ ventasHoy, onIrCorte }) => {
  const { colors } = useBzTheme();
  const [filtroTipo, setFiltroTipo] = useState<'TODOS' | 'Servicio' | 'Producto'>('TODOS');

  const ventasFiltradas = useMemo(() => {
    if (filtroTipo === 'TODOS') return ventasHoy;
    return ventasHoy.filter((v) => v.conceptos.some((c) => c.tipo === filtroTipo));
  }, [ventasHoy, filtroTipo]);

  const resumen = useMemo(() => {
    let totalServicios = 0;
    let totalProductos = 0;
    let totalPropinas = 0;
    let totalGeneral = 0;

    ventasHoy.forEach((v) => {
      totalPropinas += v.propina;
      totalGeneral += v.total;
      v.conceptos.forEach((c) => {
        if (c.tipo === 'Servicio') totalServicios += c.precio;
        else totalProductos += c.precio;
      });
    });

    return { totalServicios, totalProductos, totalPropinas, totalGeneral };
  }, [ventasHoy]);

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 12, gap: 12, paddingBottom: 24 }}
      showsVerticalScrollIndicator={false}
    >
      <Fila>
        <View style={{ flex: 1 }}>
          <Titulo texto="Historial de ventas del turno" />
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Servicios cobrados y productos vendidos en este turno
          </Text>
        </View>
        <Pressable
          onPress={onIrCorte}
          style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.BzBorder }}
        >
          <Text style={{ color: colors.BzText, fontSize: 11 }}>Corte de caja</Text>
        </Pressable>
      </Fila>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Tarjeta padding={12} radius={12} gap={2} style={{ flex: 1 }}>
          <Text style={{ color: colors.BzMuted, fontSize: 10 }}>SERVICIOS</Text>
          <Text style={{ color: colors.BzText, fontSize: 17, fontWeight: '600' }}>
            ${resumen.totalServicios}
          </Text>
        </Tarjeta>
        <Tarjeta padding={12} radius={12} gap={2} style={{ flex: 1 }}>
          <Text style={{ color: colors.BzMuted, fontSize: 10 }}>PRODUCTOS</Text>
          <Text style={{ color: colors.BzText, fontSize: 17, fontWeight: '600' }}>
            ${resumen.totalProductos}
          </Text>
        </Tarjeta>
        <Tarjeta padding={12} radius={12} gap={2} style={{ flex: 1 }}>
          <Text style={{ color: colors.BzMuted, fontSize: 10 }}>TOTAL TURNO</Text>
          <Text style={{ color: colors.BzSuccess, fontSize: 17, fontWeight: '700' }}>
            ${resumen.totalGeneral}
          </Text>
        </Tarjeta>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(
          [
            { id: 'TODOS', label: 'Todo' },
            { id: 'Servicio', label: 'Solo servicios' },
            { id: 'Producto', label: 'Con productos' },
          ] as const
        ).map((f) => (
          <ChipTexto
            key={f.id}
            texto={f.label}
            size={11}
            padH={12}
            padV={6}
            activo={filtroTipo === f.id}
            onPress={() => setFiltroTipo(f.id)}
          />
        ))}
      </View>

      <Etiqueta texto={`OPERACIONES COBRADAS (${ventasFiltradas.length})`} />

      {ventasFiltradas.length === 0 ? (
        <Tarjeta padding={16} radius={14} gap={4}>
          <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '500' }}>
            Sin ventas en este filtro
          </Text>
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Cada cobro de cita, producto en mostrador o pedido apartado aparecerá aquí al instante.
          </Text>
        </Tarjeta>
      ) : (
        ventasFiltradas.map((venta) => (
          <Tarjeta key={venta.id} padding={14} radius={14} gap={8}>
            <Fila>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '600' }}>
                  {venta.clienteNombre}
                </Text>
                <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                  {venta.hora} · #{venta.folio} · {venta.metodoPago}
                  {venta.barberoNombre ? ` · ${venta.barberoNombre}` : ''}
                </Text>
              </View>
              <Text style={{ color: colors.BzSuccess, fontSize: 16, fontWeight: '700' }}>
                +${venta.total}
              </Text>
            </Fila>

            <Divisor />

            <View style={{ gap: 4 }}>
              {venta.conceptos.map((c, idx) => (
                <Fila key={idx}>
                  <Text style={{ color: colors.BzText, fontSize: 12 }}>
                    [{c.tipo}] {c.nombre}
                  </Text>
                  <Text style={{ color: colors.BzMuted, fontSize: 12 }}>${c.precio}</Text>
                </Fila>
              ))}
              {venta.propina > 0 && (
                <Fila>
                  <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
                    Propina barbero {venta.barberoNombre ? `(${venta.barberoNombre})` : ''}
                  </Text>
                  <Text style={{ color: colors.BzSuccess, fontSize: 12, fontWeight: '600' }}>
                    +${venta.propina}
                  </Text>
                </Fila>
              )}
            </View>
          </Tarjeta>
        ))
      )}
    </ScrollView>
  );
};

/* ---------- Vista de Pedidos Apartados + Cobro de Tienda al Momento ---------- */

const VistaPedidosTiendaCaja: React.FC<{
  pedidos: PedidoApartadoRegistro[];
  productosCatalogo: ProductoCatalogoCaja[];
  sucursal: string;
  soloLectura?: boolean;
  turnoAbierto: boolean;
  ventasCount: number;
  onConfirmarEntregaPedido: (folio: string, codigo?: string) => void;
  onRegistrarCobro: (datos: {
    clienteNombre: string;
    folio: string;
    conceptos: { nombre: string; tipo: 'Servicio' | 'Producto'; precio: number }[];
    subtotal: number;
    propina: number;
    total: number;
    metodoPago: string;
  }) => void;
  onEnviarTicketWhatsApp: (datos: {
    folio: string;
    clienteNombre: string;
    lineas: LineaOrden[];
    subtotal: number;
    metodo: string;
    total: number;
  }) => Promise<void>;
}> = ({
  pedidos,
  productosCatalogo,
  soloLectura = false,
  turnoAbierto,
  ventasCount,
  onConfirmarEntregaPedido,
  onRegistrarCobro,
  onEnviarTicketWhatsApp,
}) => {
  const { colors } = useBzTheme();
  const pendientes = pedidos.filter((p) => p.estado === 'PENDIENTE');
  const entregados = pedidos.filter((p) => p.estado === 'ENTREGADO');

  // Sub-flujo interno exclusivo de Pedidos Tienda (no toca Cobro POS)
  const [pasoTienda, setPasoTienda] = useState<'LISTA' | 'CARRITO' | 'PAGO' | 'TICKET'>('LISTA');
  const [pedidoActivo, setPedidoActivo] = useState<PedidoApartadoRegistro | null>(null);
  const [clienteTienda, setClienteTienda] = useState('Cliente tienda');
  const [lineasTienda, setLineasTienda] = useState<LineaOrden[]>([]);

  // Modales internos de escaneo y agregar producto
  const [pedidoAEscanear, setPedidoAEscanear] = useState<PedidoApartadoRegistro | null>(null);
  const [escanerAbierto, setEscanerAbierto] = useState(false);
  const [agregarProdAbierto, setAgregarProdAbierto] = useState(false);

  // Estados de cobro
  const [metodoPago, setMetodoPago] = useState('Efectivo');
  const [efectivoRecibido, setEfectivoRecibido] = useState('0');
  const [ultimoTicket, setUltimoTicket] = useState<{
    folio: string;
    cliente: string;
    lineas: LineaOrden[];
    total: number;
    metodo: string;
  } | null>(null);

  const totalTienda = useMemo(
    () => lineasTienda.reduce((acc, l) => acc + l.precio * l.cantidad, 0),
    [lineasTienda],
  );

  const agregarProductoALineas = (prod: ProductoCatalogoCaja, cantidad = 1) => {
    setLineasTienda((prev) => {
      const idx = prev.findIndex((l) => l.concepto.toLowerCase() === prod.nombre.toLowerCase());
      if (idx >= 0) {
        const copia = [...prev];
        copia[idx] = { ...copia[idx], cantidad: copia[idx].cantidad + cantidad };
        return copia;
      }
      const nuevoId = Math.max(0, ...prev.map((l) => l.id)) + 1;
      return [
        ...prev,
        {
          id: nuevoId,
          concepto: prod.nombre,
          detalle: prod.desc,
          tipo: 'Producto',
          precio: prod.precio,
          cantidad,
        },
      ];
    });
  };

  const abrirCarritoConPedido = (pedido: PedidoApartadoRegistro) => {
    setPedidoActivo(pedido);
    setClienteTienda(pedido.clienteNombre);
    setLineasTienda(
      pedido.lineas.map((l, i) => {
        const prodCatalogo = productosCatalogo.find(
          (p) => p.nombre.trim().toLowerCase() === l.nombre.trim().toLowerCase(),
        );
        const precioUnitario = l.precio > 0 ? l.precio : (prodCatalogo?.precio ?? 0);

        return {
          id: i + 1,
          concepto: l.nombre,
          detalle: `Ticket apartado #${pedido.folio}`,
          tipo: 'Producto',
          precio: precioUnitario,
          cantidad: l.cantidad,
        };
      }),
    );
    setPasoTienda('CARRITO');
  };

  const abrirVentaDirectaTienda = (productoInicial?: ProductoCatalogoCaja) => {
    setPedidoActivo(null);
    setClienteTienda('Cliente tienda');
    setLineasTienda(
      productoInicial
        ? [
            {
              id: 1,
              concepto: productoInicial.nombre,
              detalle: productoInicial.desc,
              tipo: 'Producto',
              precio: productoInicial.precio,
              cantidad: 1,
            },
          ]
        : [],
    );
    setPasoTienda('CARRITO');
  };

  /* -------------------- PASO: PAGO DE TIENDA -------------------- */
  if (pasoTienda === 'PAGO' && !soloLectura) {
    const montoRecibido = parseInt(efectivoRecibido, 10) || 0;
    const cambio = Math.max(0, montoRecibido - totalTienda);
    const pagoInvalido = metodoPago === 'Efectivo' && montoRecibido < totalTienda;
    const presets = [
      { valor: String(totalTienda), etq: 'Exacto' },
      { valor: '250', etq: '$250' },
      { valor: '300', etq: '$300' },
      { valor: '500', etq: '$500' },
    ];

    return (
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16, gap: 14, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        <Volver onPress={() => setPasoTienda('CARRITO')} texto="‹ Volver a la compra" />

        <View>
          <Titulo texto="Cobro de tienda" size={24} />
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
            {clienteTienda} {pedidoActivo ? `· Ticket #${pedidoActivo.folio}` : ''}
          </Text>
        </View>

        <Tarjeta padding={16} radius={14} gap={10}>
          {lineasTienda.map((l) => (
            <Fila key={l.id}>
              <Text style={{ color: colors.BzMuted, fontSize: 13.5 }}>
                {l.cantidad > 1 ? `${l.cantidad} × ` : ''}
                {l.concepto}
              </Text>
              <Text style={{ color: colors.BzText, fontSize: 14.5, fontWeight: '700' }}>
                ${l.precio * l.cantidad}
              </Text>
            </Fila>
          ))}
        </Tarjeta>

        <View style={{ alignItems: 'center', paddingVertical: 6 }}>
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>Total a cobrar</Text>
          <Text style={{ color: colors.BzText, fontSize: 44, fontWeight: '800' }}>
            ${totalTienda}
          </Text>
        </View>

        <View
          style={{
            flexDirection: 'row',
            backgroundColor: colors.BzCard,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: colors.BzBorder,
            padding: 4,
          }}
        >
          {['Efectivo', 'Tarjeta', 'Transferencia'].map((m) => {
            const activo = metodoPago === m;
            return (
              <Pressable
                key={m}
                onPress={() => setMetodoPago(m)}
                style={{
                  flex: 1,
                  height: 42,
                  borderRadius: 999,
                  backgroundColor: activo ? '#E2C46D' : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    color: activo ? '#141416' : colors.BzText,
                    fontSize: 13,
                    fontWeight: activo ? '700' : '600',
                  }}
                >
                  {m}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {metodoPago === 'Efectivo' ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: colors.BzCard,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.BzBorder,
                paddingHorizontal: 18,
                height: 56,
              }}
            >
              <Text style={{ color: colors.BzMuted, fontSize: 14 }}>Recibido</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ color: colors.BzText, fontSize: 22, fontWeight: '800' }}>$</Text>
                <TextInput
                  value={efectivoRecibido}
                  onChangeText={(txt) => setEfectivoRecibido(txt.replace(/[^0-9]/g, ''))}
                  keyboardType="numeric"
                  style={{
                    color: colors.BzText,
                    fontSize: 22,
                    fontWeight: '800',
                    minWidth: 48,
                    textAlign: 'right',
                    padding: 0,
                  }}
                />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {presets.map((p) => {
                const activo = efectivoRecibido === p.valor;
                return (
                  <Pressable
                    key={p.etq}
                    onPress={() => setEfectivoRecibido(p.valor)}
                    style={{
                      flex: 1,
                      height: 38,
                      borderRadius: 10,
                      backgroundColor: activo ? '#221E14' : colors.BzCard,
                      borderWidth: 1,
                      borderColor: activo ? '#E2C46D' : colors.BzBorder,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      style={{
                        color: activo ? '#E2C46D' : colors.BzText,
                        fontSize: 12.5,
                        fontWeight: '700',
                      }}
                    >
                      {p.etq}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: colors.BzCard,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.BzBorder,
                paddingHorizontal: 18,
                height: 56,
              }}
            >
              <Text style={{ color: colors.BzMuted, fontSize: 14 }}>Cambio</Text>
              <Text style={{ color: colors.BzSuccess, fontSize: 22, fontWeight: '800' }}>
                ${cambio}
              </Text>
            </View>
          </>
        ) : (
          <Tarjeta padding={16} radius={14}>
            <Text style={{ color: colors.BzMuted, fontSize: 13, lineHeight: 19 }}>
              {metodoPago === 'Tarjeta'
                ? `Cobra $${totalTienda} en la terminal bancaria y confirma la operación.`
                : `Verifica el comprobante de transferencia bancaria por $${totalTienda}.`}
            </Text>
          </Tarjeta>
        )}

        <BotonPrimario
          texto={`Confirmar pago · $${totalTienda}`}
          height={52}
          disabled={pagoInvalido}
          onPress={async () => {
            const folioFinal = pedidoActivo
              ? pedidoActivo.folio
              : `TDA-${String(ventasCount + 1).padStart(5, '0')}`;

            if (pedidoActivo) {
              onConfirmarEntregaPedido(pedidoActivo.folio, pedidoActivo.folio);
            }

            onRegistrarCobro({
              clienteNombre: clienteTienda,
              folio: folioFinal,
              conceptos: lineasTienda.map((l) => ({
                nombre: l.cantidad > 1 ? `${l.cantidad}× ${l.concepto}` : l.concepto,
                tipo: 'Producto',
                precio: l.precio * l.cantidad,
              })),
              subtotal: totalTienda,
              propina: 0,
              total: totalTienda,
              metodoPago,
            });

            setUltimoTicket({
              folio: folioFinal,
              cliente: clienteTienda,
              lineas: [...lineasTienda],
              total: totalTienda,
              metodo: metodoPago,
            });
            setPasoTienda('TICKET');

            await onEnviarTicketWhatsApp({
              folio: folioFinal,
              clienteNombre: clienteTienda,
              lineas: [...lineasTienda],
              subtotal: totalTienda,
              metodo: metodoPago,
              total: totalTienda,
            });
          }}
        />
      </ScrollView>
    );
  }

  /* -------------------- PASO: TICKET COBRADO -------------------- */
  if (pasoTienda === 'TICKET' && ultimoTicket) {
    return (
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingVertical: 24,
          alignItems: 'center',
          gap: 14,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={{
            width: 62,
            height: 62,
            borderRadius: 31,
            backgroundColor: colors.BzCard,
            borderWidth: 1.5,
            borderColor: colors.BzSuccess,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: colors.BzSuccess, fontSize: 26 }}>✓</Text>
        </View>

        <Titulo texto="Compra de tienda cobrada" size={22} />
        <Text style={{ color: colors.BzMuted, fontSize: 12.5 }}>
          Folio #{ultimoTicket.folio} · {ultimoTicket.cliente}
        </Text>

        <Tarjeta padding={16} style={{ width: '100%' }}>
          {ultimoTicket.lineas.map((l) => (
            <Fila key={l.id}>
              <Text style={{ color: colors.BzText, fontSize: 13 }}>
                {l.cantidad} × {l.concepto}
              </Text>
              <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
                ${l.precio * l.cantidad}
              </Text>
            </Fila>
          ))}
          <Divisor />
          <Fila>
            <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Método</Text>
            <Text style={{ color: colors.BzText, fontSize: 13 }}>{ultimoTicket.metodo}</Text>
          </Fila>
          <Fila>
            <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '700' }}>Total pagado</Text>
            <Text style={{ color: colors.BzSuccess, fontSize: 17, fontWeight: '800' }}>
              ${ultimoTicket.total}
            </Text>
          </Fila>
        </Tarjeta>

        <View style={{ width: '100%', gap: 10 }}>
          <BotonPrimario
            texto="Reenviar ticket por WhatsApp"
            onPress={() =>
              onEnviarTicketWhatsApp({
                folio: ultimoTicket.folio,
                clienteNombre: ultimoTicket.cliente,
                lineas: ultimoTicket.lineas,
                subtotal: ultimoTicket.total,
                metodo: ultimoTicket.metodo,
                total: ultimoTicket.total,
              })
            }
          />
          <BotonSecundario
            texto="Volver a Pedidos tienda"
            height={48}
            onPress={() => {
              setPedidoActivo(null);
              setLineasTienda([]);
              setPasoTienda('LISTA');
            }}
          />
        </View>
      </ScrollView>
    );
  }

  /* -------------------- PASO: CARRITO / SUMAR PRODUCTOS AL TICKET -------------------- */
  if (pasoTienda === 'CARRITO' && !soloLectura) {
    return (
      <>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 14, gap: 14, paddingBottom: 32 }}
          showsVerticalScrollIndicator={false}
        >
          <Volver
            onPress={() => {
              setPedidoActivo(null);
              setLineasTienda([]);
              setPasoTienda('LISTA');
            }}
            texto="‹ Volver a Pedidos tienda"
          />

          <Tarjeta padding={16} radius={16} gap={4}>
            <Text style={{ color: '#E2C46D', fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>
              {pedidoActivo
                ? `TICKET APARTADO #${pedidoActivo.folio}`
                : 'VENTA DE TIENDA AL MOMENTO'}
            </Text>
            <Titulo texto={clienteTienda} size={22} />
            <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
              Agrega más productos si el cliente desea llevar algo extra y finaliza su compra.
            </Text>
          </Tarjeta>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable
              onPress={() => setAgregarProdAbierto(true)}
              style={{
                flex: 1,
                height: 48,
                borderRadius: 12,
                backgroundColor: colors.BzCard,
                borderWidth: 1.5,
                borderColor: '#E2C46D',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: colors.BzText, fontSize: 13.5, fontWeight: '700' }}>
                + Agregar más productos
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setPedidoAEscanear(null);
                setEscanerAbierto(true);
              }}
              style={{
                paddingHorizontal: 16,
                height: 48,
                borderRadius: 12,
                backgroundColor: '#221E14',
                borderWidth: 1.5,
                borderColor: '#E2C46D',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#E2C46D', fontSize: 13, fontWeight: '800' }}>
                📷 Escanear
              </Text>
            </Pressable>
          </View>

          <Tarjeta padding={16} radius={16} gap={10}>
            <Fila>
              <Etiqueta texto={`PRODUCTOS EN COMPRA (${lineasTienda.length})`} />
              <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                {lineasTienda.reduce((acc, l) => acc + l.cantidad, 0)} pzas
              </Text>
            </Fila>

            {lineasTienda.length === 0 ? (
              <Text style={{ color: colors.BzMuted, fontSize: 13, paddingVertical: 6 }}>
                Aún no hay productos en esta compra.
              </Text>
            ) : (
              lineasTienda.map((item, idx) => (
                <View key={item.id} style={{ gap: 8 }}>
                  {idx > 0 && <Divisor />}
                  <Fila>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '600' }}>
                        {item.cantidad > 1 ? `${item.cantidad} × ` : ''}
                        {item.concepto}
                      </Text>
                      <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                        ${item.precio} c/u
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '700' }}>
                        ${item.precio * item.cantidad}
                      </Text>
                      <Pressable
                        onPress={() =>
                          setLineasTienda((prev) => prev.filter((l) => l.id !== item.id))
                        }
                        hitSlop={8}
                      >
                        <Text style={{ color: colors.BzDanger, fontSize: 14, fontWeight: '700' }}>
                          ✕
                        </Text>
                      </Pressable>
                    </View>
                  </Fila>
                </View>
              ))
            )}

            <Divisor />

            <Fila>
              <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '700' }}>
                Total a pagar
              </Text>
              <Text style={{ color: colors.BzText, fontSize: 28, fontWeight: '800' }}>
                ${totalTienda}
              </Text>
            </Fila>
          </Tarjeta>

          <BotonPrimario
            texto={
              turnoAbierto
                ? `Finalizar compra y cobrar · $${totalTienda}`
                : 'Empezar turno para cobrar'
            }
            height={52}
            disabled={!turnoAbierto || lineasTienda.length === 0}
            onPress={() => {
              setEfectivoRecibido(String(totalTienda));
              setPasoTienda('PAGO');
            }}
          />
        </ScrollView>

        <BzSheet visible={agregarProdAbierto} onDismiss={() => setAgregarProdAbierto(false)}>
          <FlujoAgregarConceptoSheet
            soloProductos
            clienteNombre={clienteTienda}
            productosCatalogo={productosCatalogo}
            onConfirmarConcepto={(concepto, detalle, _tipo, precioUnitario, cantidad) => {
              const prodReal = productosCatalogo.find(
                (p) => p.nombre.trim().toLowerCase() === concepto.trim().toLowerCase(),
              );
              const precioFinal =
                precioUnitario > 0 ? precioUnitario : (prodReal?.precio ?? 0);

              agregarProductoALineas(
                {
                  id: prodReal?.id ?? `prod-${Date.now()}`,
                  codigoBarras: prodReal?.codigoBarras ?? '',
                  nombre: prodReal?.nombre ?? concepto,
                  desc: prodReal?.desc ?? detalle,
                  precio: precioFinal,
                },
                cantidad,
              );
            }}
            onTerminarYVolverCuenta={() => setAgregarProdAbierto(false)}
          />
        </BzSheet>

        <BzSheet visible={escanerAbierto} onDismiss={() => setEscanerAbierto(false)}>
          <EscanerCodigoBarrasSheet
            pedidoObjetivo={null}
            productosCatalogo={productosCatalogo}
            onValidarCodigo={(codigo) => {
              const limpio = codigo.trim().toLowerCase();
              const prod = productosCatalogo.find(
                (p) =>
                  p.codigoBarras.toLowerCase() === limpio ||
                  p.id.toLowerCase() === limpio ||
                  p.id.slice(0, 8).toLowerCase() === limpio,
              );
              if (prod) return { ok: true, tipo: 'PRODUCTO', producto: prod };
              return { ok: false, motivo: `Código "${codigo}" no coincide con ningún producto.` };
            }}
            onPedidoEscaneado={() => {}}
            onProductoEscaneado={(prod) => {
              agregarProductoALineas(prod, 1);
              setEscanerAbierto(false);
            }}
            onCerrar={() => setEscanerAbierto(false)}
          />
        </BzSheet>
      </>
    );
  }

  /* -------------------- PASO: LISTA PRINCIPAL DE PEDIDOS TIENDA -------------------- */
  return (
    <>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 12, gap: 12, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
      >
        <Fila>
          <View style={{ flex: 1 }}>
            <Titulo texto="Pedidos y venta en tienda" />
            <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
              {soloLectura
                ? 'Vista de supervisión: pedidos pendientes y entregados en tienda.'
                : 'Escanea tickets apartados, suma más productos o cobra artículos al momento.'}
            </Text>
          </View>
        </Fila>

        {!soloLectura && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <BotonPrimario
                texto="📷 Escanear ticket"
                height={48}
                disabled={!turnoAbierto}
                onPress={() => {
                  setPedidoAEscanear(null);
                  setEscanerAbierto(true);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <BotonSecundario
                texto="+ Cobrar productos"
                height={48}
                onPress={() => {
                  if (!turnoAbierto) return;
                  abrirVentaDirectaTienda();
                }}
              />
            </View>
          </View>
        )}

        <Etiqueta texto={`PENDIENTES DE RECOGER (${pendientes.length})`} />

        {pendientes.length === 0 ? (
          <Tarjeta padding={16} radius={14} gap={4}>
            <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '500' }}>
              No hay pedidos apartados pendientes
            </Text>
            <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
              Puedes usar "+ Cobrar productos" para vender artículos de tienda al momento.
            </Text>
          </Tarjeta>
        ) : (
          pendientes.map((pedido) => {
            const totalCalculadoPedido = pedido.lineas.reduce((acc, l) => {
              const prodCatalogo = productosCatalogo.find(
                (p) => p.nombre.trim().toLowerCase() === l.nombre.trim().toLowerCase(),
              );
              const precioUnitario = l.precio > 0 ? l.precio : (prodCatalogo?.precio ?? 0);
              return acc + precioUnitario * l.cantidad;
            }, 0);
            const totalMostrar = pedido.total > 0 ? pedido.total : totalCalculadoPedido;

            return (
              <Tarjeta key={pedido.folio} padding={14} radius={14} gap={10}>
                <Fila>
                  <View>
                    <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '600' }}>
                      {pedido.clienteNombre}
                    </Text>
                    <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                      Folio #{pedido.folio} · {pedido.creadoEn} · {pedido.sucursal}
                    </Text>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 16,
                      backgroundColor: colors.BzBg,
                      borderWidth: 1,
                      borderColor: colors.BzWarning,
                    }}
                  >
                    <Text style={{ color: colors.BzWarning, fontSize: 10, fontWeight: '600' }}>
                      🔒 Sin escanear
                    </Text>
                  </View>
                </Fila>

                <Divisor />

                <View style={{ gap: 4 }}>
                  {pedido.lineas.map((l) => {
                    const prodCatalogo = productosCatalogo.find(
                      (p) => p.nombre.trim().toLowerCase() === l.nombre.trim().toLowerCase(),
                    );
                    const precioUnitario = l.precio > 0 ? l.precio : (prodCatalogo?.precio ?? 0);

                    return (
                      <Fila key={l.id}>
                        <Text style={{ color: colors.BzText, fontSize: 12 }}>
                          {l.cantidad} × {l.nombre}
                        </Text>
                        <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
                          ${precioUnitario * l.cantidad}
                        </Text>
                      </Fila>
                    );
                  })}
                </View>

                <Divisor />

                <Fila>
                  <Text style={{ color: colors.BzMuted, fontSize: 12 }}>Total apartado</Text>
                  <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '600' }}>
                    ${totalMostrar}
                  </Text>
                </Fila>

                {!soloLectura && (
                  <BotonSecundario
                    texto="📷 Escanear ticket para sumar productos y cobrar"
                    height={44}
                    onPress={() => {
                      if (!turnoAbierto) return;
                      setPedidoAEscanear(pedido);
                      setEscanerAbierto(true);
                    }}
                  />
                )}
              </Tarjeta>
            );
          })
        )}

        {entregados.length > 0 && (
          <>
            <View style={{ height: 4 }} />
            <Etiqueta texto={`ENTREGADOS HOY (${entregados.length})`} />
            {entregados.map((p) => (
              <Tarjeta key={p.folio} padding={12} radius={12} gap={6}>
                <Fila>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
                      #{p.folio} · {p.clienteNombre}
                    </Text>
                    <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                      Ticket verificado ({p.codigoVerificado}) · Entregado {p.entregadoEn}
                    </Text>
                  </View>
                  <Text style={{ color: colors.BzSuccess, fontSize: 13, fontWeight: '600' }}>
                    ✓ ${p.total}
                  </Text>
                </Fila>
              </Tarjeta>
            ))}
          </>
        )}
      </ScrollView>

      {!soloLectura && (
        <BzSheet
          visible={escanerAbierto}
          onDismiss={() => {
            setPedidoAEscanear(null);
            setEscanerAbierto(false);
          }}
        >
          <EscanerCodigoBarrasSheet
            pedidoObjetivo={pedidoAEscanear}
            productosCatalogo={productosCatalogo}
            onValidarCodigo={(codigo) => {
              const limpio = codigo.trim();
              const limpioLower = limpio.toLowerCase();
              const folioLimpio = limpioLower.replace(/^#/, '');

              const pedidoMatch = pedidos.find(
                (p) => p.folio.toLowerCase().replace(/^#/, '') === folioLimpio,
              );

              if (pedidoMatch) {
                if (pedidoAEscanear && pedidoMatch.folio !== pedidoAEscanear.folio) {
                  return {
                    ok: false,
                    motivo: `Este ticket pertenece a #${pedidoMatch.folio}, no a #${pedidoAEscanear.folio}.`,
                  };
                }
                if (pedidoMatch.estado === 'ENTREGADO') {
                  return {
                    ok: false,
                    motivo: `El ticket #${pedidoMatch.folio} ya fue entregado anteriormente.`,
                  };
                }
                return { ok: true, tipo: 'PEDIDO', pedido: pedidoMatch };
              }

              if (pedidoAEscanear) {
                return {
                  ok: false,
                  motivo: `Código "${limpio}" no coincide con el ticket #${pedidoAEscanear.folio}.`,
                };
              }

              const prodMatch = productosCatalogo.find(
                (p) =>
                  p.codigoBarras.toLowerCase() === limpioLower ||
                  p.id.toLowerCase() === limpioLower ||
                  p.id.slice(0, 8).toLowerCase() === limpioLower,
              );

              if (prodMatch) {
                return { ok: true, tipo: 'PRODUCTO', producto: prodMatch };
              }

              return {
                ok: false,
                motivo: `Código "${limpio}" no coincide con ningún ticket apartado ni producto.`,
              };
            }}
            onPedidoEscaneado={(pedido) => {
              setPedidoAEscanear(null);
              setEscanerAbierto(false);
              abrirCarritoConPedido(pedido);
            }}
            onProductoEscaneado={(prod) => {
              setPedidoAEscanear(null);
              setEscanerAbierto(false);
              abrirVentaDirectaTienda(prod);
            }}
            onCerrar={() => {
              setPedidoAEscanear(null);
              setEscanerAbierto(false);
            }}
          />
        </BzSheet>
      )}
    </>
  );
};

/* ---------- Sheet Escáner REAL (Cámara iOS/Android + Pistola USB/Bluetooth + Manual) ---------- */

type ResultadoValidacionEscaner =
  | { ok: true; tipo: 'PEDIDO'; pedido: PedidoApartadoRegistro }
  | { ok: true; tipo: 'PRODUCTO'; producto: ProductoCatalogoCaja }
  | { ok: false; motivo: string };

const EscanerCodigoBarrasSheet: React.FC<{
  pedidoObjetivo: PedidoApartadoRegistro | null;
  productosCatalogo: ProductoCatalogoCaja[];
  onValidarCodigo: (codigo: string) => ResultadoValidacionEscaner;
  onPedidoEscaneado: (pedido: PedidoApartadoRegistro) => void;
  onProductoEscaneado: (producto: ProductoCatalogoCaja) => void;
  onCerrar: () => void;
}> = ({
  pedidoObjetivo,
  productosCatalogo,
  onValidarCodigo,
  onPedidoEscaneado,
  onProductoEscaneado,
  onCerrar,
}) => {
  const { colors } = useBzTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [codigoEntrada, setCodigoEntrada] = useState('');
  const [errorEscaneo, setErrorEscaneo] = useState<string | null>(null);
  const [ultimoLeidoDebug, setUltimoLeidoDebug] = useState<string | null>(null);
  const [linternaActiva, setLinternaActiva] = useState(false);
  const bloqueoLecturaRef = useRef(false);

  const ejecutarValidacion = (valor: string) => {
    const limpio = valor.trim();
    if (!limpio) return;

    const res = onValidarCodigo(limpio);
    if (!res.ok) {
      setErrorEscaneo(res.motivo);
      setTimeout(() => {
        bloqueoLecturaRef.current = false;
      }, 1200);
      return;
    }

    setErrorEscaneo(null);
    if (res.tipo === 'PRODUCTO') {
      onProductoEscaneado(res.producto);
      return;
    }

    onPedidoEscaneado(res.pedido);
  };

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (bloqueoLecturaRef.current) return;
    const raw = (result?.data ?? '').trim();
    if (!raw) return;

    bloqueoLecturaRef.current = true;
    setUltimoLeidoDebug(`${raw} (${result.type})`);
    setCodigoEntrada(raw);
    ejecutarValidacion(raw);
  };

  const permisoOtorgado = Boolean(permission?.granted);

  return (
    <>
      <Fila>
        <Titulo
          texto={pedidoObjetivo ? 'Escáner de ticket' : 'Escáner de código de barras'}
          size={20}
        />
        {pedidoObjetivo && (
          <Text style={{ color: colors.BzMuted, fontSize: 12, fontWeight: '600' }}>
            #{pedidoObjetivo.folio}
          </Text>
        )}
      </Fila>

      <View style={{ gap: 8 }}>
        <TextInput
          value={codigoEntrada}
          onChangeText={(t) => {
            setCodigoEntrada(t);
            setErrorEscaneo(null);
          }}
          onSubmitEditing={() => ejecutarValidacion(codigoEntrada)}
          placeholder={
            pedidoObjetivo
              ? `Escanea o escribe folio #${pedidoObjetivo.folio}`
              : 'Escanea con lector USB o escribe folio / código...'
          }
          placeholderTextColor={colors.BzMuted}
          autoCapitalize="characters"
          returnKeyType="done"
          style={[
            styles.inputCodigo,
            {
              color: colors.BzText,
              backgroundColor: colors.BzBg,
              borderColor: errorEscaneo ? colors.BzDanger : '#E2C46D',
            },
          ]}
        />
        <BotonPrimario
          texto={
            pedidoObjetivo
              ? 'Abrir cuenta del ticket'
              : 'Abrir cuenta del ticket / producto'
          }
          height={46}
          disabled={!codigoEntrada.trim()}
          onPress={() => ejecutarValidacion(codigoEntrada)}
        />
      </View>

      {Platform.OS !== 'web' && permisoOtorgado ? (
        <View
          style={[
            styles.camaraWrapper,
            { borderColor: errorEscaneo ? colors.BzDanger : colors.BzText },
          ]}
        >
          <CameraView
            style={styles.capaCompleta}
            facing="back"
            autofocus="on"
            enableTorch={linternaActiva}
            barcodeScannerSettings={{
              barcodeTypes: [
                'code128',
                'code39',
                'code93',
                'ean13',
                'ean8',
                'qr',
                'upc_a',
                'upc_e',
                'itf14',
                'codabar',
              ],
            }}
            onBarcodeScanned={handleBarcodeScanned}
          />
          <View style={styles.overlayMira}>
            <Pressable
              onPress={() => setLinternaActiva((v) => !v)}
              style={{
                position: 'absolute',
                top: 10,
                right: 10,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 12,
                backgroundColor: linternaActiva ? '#E2C46D' : 'rgba(0,0,0,0.65)',
              }}
            >
              <Text
                style={{
                  color: linternaActiva ? '#141416' : '#FFFFFF',
                  fontSize: 11,
                  fontWeight: '700',
                }}
              >
                {linternaActiva ? '🔦 Luz ON' : '🔦 Luz'}
              </Text>
            </Pressable>

            <View style={styles.cuadroMira}>
              <View style={[styles.laserLinea, { backgroundColor: colors.BzDanger }]} />
            </View>
            <View style={styles.etiquetaCamaraPill}>
              <Text style={styles.etiquetaCamaraTxt}>
                {ultimoLeidoDebug
                  ? `Leído: ${ultimoLeidoDebug}`
                  : 'Apunta al código de barras del ticket o producto'}
              </Text>
            </View>
          </View>
        </View>
      ) : (
        Platform.OS !== 'web' && (
          <View
            style={[
              styles.visorEscaner,
              { backgroundColor: colors.BzBg, borderColor: errorEscaneo ? colors.BzDanger : colors.BzBorder },
            ]}
          >
            <Text style={{ color: colors.BzText, fontSize: 13.5, fontWeight: '600', textAlign: 'center' }}>
              También puedes escanear con la cámara
            </Text>
            <View style={{ width: '100%', marginTop: 10 }}>
              <BotonSecundario
                texto="Activar cámara"
                height={42}
                onPress={() => requestPermission()}
              />
            </View>
          </View>
        )
      )}

      {errorEscaneo && (
        <View
          style={{
            padding: 10,
            borderRadius: 10,
            backgroundColor: colors.BzBg,
            borderWidth: 1,
            borderColor: colors.BzDanger,
          }}
        >
          <Text style={{ color: colors.BzDanger, fontSize: 12, fontWeight: '500' }}>
            ⚠ {errorEscaneo}
          </Text>
        </View>
      )}

      {!pedidoObjetivo && productosCatalogo.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={{ color: colors.BzMuted, fontSize: 11, fontWeight: '700' }}>
            SELECCIÓN RÁPIDA DE PRODUCTO ({productosCatalogo.length})
          </Text>
          <ScrollView style={{ maxHeight: 150 }} contentContainerStyle={{ gap: 6 }}>
            {productosCatalogo.slice(0, 8).map((prod) => (
              <Pressable
                key={prod.id}
                onPress={() => onProductoEscaneado(prod)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 10,
                  backgroundColor: colors.BzBg,
                  borderWidth: 1,
                  borderColor: colors.BzBorder,
                }}
              >
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ color: colors.BzText, fontSize: 12.5, fontWeight: '600' }} numberOfLines={1}>
                    {prod.nombre}
                  </Text>
                  <Text style={{ color: colors.BzMuted, fontSize: 10.5 }}>
                    Cód: {prod.codigoBarras}
                  </Text>
                </View>
                <Text style={{ color: '#E2C46D', fontSize: 13, fontWeight: '800' }}>
                  ${prod.precio} ›
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      <BotonSecundario texto="Cancelar" height={44} onPress={onCerrar} />
    </>
  );
};

/* ---------- Vista Pago (Cobro POS) ---------- */

const VistaPago: React.FC<{
  soloProductos?: boolean;
  clienteNombre: string;
  barberoNombre?: string;
  lineas: LineaOrden[];
  subtotal: number;
  propinaPct: number;
  propinaMonto: number;
  total: number;
  metodo: string;
  recibido: string;
  onCambiarPropina: (pct: number) => void;
  onCambiarMetodo: (m: string) => void;
  onCambiarRecibido: (v: string) => void;
  onVolver: () => void;
  onConfirmarPago: () => void;
}> = ({
  soloProductos = false,
  clienteNombre,
  barberoNombre,
  lineas,
  propinaPct,
  total,
  metodo,
  recibido,
  onCambiarPropina,
  onCambiarMetodo,
  onCambiarRecibido,
  onVolver,
  onConfirmarPago,
}) => {
  const { colors } = useBzTheme();
  const montoRecibido = parseInt(recibido, 10) || 0;
  const cambio = Math.max(0, montoRecibido - total);

  const opcionesPropina = [
    { pct: 0, label: 'Sin propina' },
    { pct: 10, label: '10%' },
    { pct: 15, label: '15%' },
    { pct: 20, label: '20%' },
  ];

  const presets = [
    { valor: String(total), etq: 'Exacto' },
    { valor: '250', etq: '$250' },
    { valor: '300', etq: '$300' },
    { valor: '500', etq: '$500' },
  ];

  const pagoInvalido = metodo === 'Efectivo' && montoRecibido < total;

  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingVertical: 18,
        gap: 16,
        paddingBottom: 32,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}
      showsVerticalScrollIndicator={false}
    >
      <Pressable onPress={onVolver} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
        <Text style={{ color: colors.BzMuted, fontSize: 13, fontWeight: '500' }}>
          ‹ Volver
        </Text>
      </Pressable>

      <View style={{ gap: 2 }}>
        <Text style={{ color: colors.BzText, fontSize: 26, fontWeight: '800' }}>
          {soloProductos ? 'Cobro de productos' : 'Cobro'}
        </Text>
        <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
          {clienteNombre}
        </Text>
      </View>

      <View
        style={{
          backgroundColor: colors.BzCard,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.BzBorder,
          padding: 18,
          gap: 14,
        }}
      >
        {lineas.map((l) => (
          <View
            key={l.id}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Text style={{ color: colors.BzMuted, fontSize: 14 }}>
              {l.cantidad > 1 ? `${l.cantidad} × ` : ''}
              {l.concepto}
            </Text>
            <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '700' }}>
              ${l.precio * l.cantidad}
            </Text>
          </View>
        ))}

        {barberoNombre && !soloProductos && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.BzMuted, fontSize: 14 }}>Barbero</Text>
            <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '700' }}>
              {barberoNombre}
            </Text>
          </View>
        )}

        {!soloProductos && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 2 }}>
            {opcionesPropina.map((op) => {
              const activo = propinaPct === op.pct;
              return (
                <Pressable
                  key={op.pct}
                  onPress={() => onCambiarPropina(op.pct)}
                  style={{
                    flex: 1,
                    height: 40,
                    borderRadius: 10,
                    backgroundColor: activo ? '#221E14' : colors.BzBg,
                    borderWidth: 1,
                    borderColor: activo ? '#E2C46D' : colors.BzBorder,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      color: activo ? '#E2C46D' : colors.BzText,
                      fontSize: 12.5,
                      fontWeight: activo ? '700' : '600',
                    }}
                  >
                    {op.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      <View style={{ alignItems: 'center', paddingVertical: 8, gap: 4 }}>
        <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Total a cobrar</Text>
        <Text style={{ color: colors.BzText, fontSize: 46, fontWeight: '800', letterSpacing: -1 }}>
          ${total}
        </Text>
      </View>

      <View
        style={{
          flexDirection: 'row',
          backgroundColor: colors.BzCard,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: colors.BzBorder,
          padding: 4,
        }}
      >
        {['Efectivo', 'Tarjeta', 'Transferencia'].map((m) => {
          const activo = metodo === m;
          return (
            <Pressable
              key={m}
              onPress={() => onCambiarMetodo(m)}
              style={{
                flex: 1,
                height: 42,
                borderRadius: 999,
                backgroundColor: activo ? '#E2C46D' : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  color: activo ? '#141416' : colors.BzText,
                  fontSize: 13.5,
                  fontWeight: activo ? '700' : '600',
                }}
              >
                {m}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {metodo === 'Efectivo' ? (
        <>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: colors.BzCard,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: colors.BzBorder,
              paddingHorizontal: 18,
              height: 58,
            }}
          >
            <Text style={{ color: colors.BzMuted, fontSize: 14 }}>Recibido</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ color: colors.BzText, fontSize: 22, fontWeight: '800' }}>$</Text>
              <TextInput
                value={recibido}
                onChangeText={(txt) => onCambiarRecibido(txt.replace(/[^0-9]/g, ''))}
                keyboardType="numeric"
                style={{
                  color: colors.BzText,
                  fontSize: 22,
                  fontWeight: '800',
                  minWidth: 48,
                  textAlign: 'right',
                  padding: 0,
                }}
              />
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            {presets.map((p) => {
              const activo = recibido === p.valor;
              return (
                <Pressable
                  key={p.etq}
                  onPress={() => onCambiarRecibido(p.valor)}
                  style={{
                    flex: 1,
                    height: 40,
                    borderRadius: 10,
                    backgroundColor: activo ? '#221E14' : colors.BzCard,
                    borderWidth: 1,
                    borderColor: activo ? '#E2C46D' : colors.BzBorder,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      color: activo ? '#E2C46D' : colors.BzText,
                      fontSize: 13,
                      fontWeight: activo ? '700' : '600',
                    }}
                  >
                    {p.etq}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: colors.BzCard,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: colors.BzBorder,
              paddingHorizontal: 18,
              height: 58,
            }}
          >
            <Text style={{ color: colors.BzMuted, fontSize: 14 }}>Cambio</Text>
            <Text style={{ color: colors.BzSuccess, fontSize: 22, fontWeight: '800' }}>
              ${cambio}
            </Text>
          </View>
        </>
      ) : (
        <View
          style={{
            backgroundColor: colors.BzCard,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.BzBorder,
            padding: 18,
          }}
        >
          <Text style={{ color: colors.BzMuted, fontSize: 13.5, lineHeight: 20 }}>
            {metodo === 'Tarjeta'
              ? `Cobra $${total} en la terminal bancaria y confirma la operación.`
              : `Verifica el comprobante de transferencia bancaria por $${total}.`}
          </Text>
        </View>
      )}

      <Pressable
        disabled={pagoInvalido}
        onPress={onConfirmarPago}
        style={({ pressed }) => [
          {
            marginTop: 4,
            height: 54,
            borderRadius: 14,
            backgroundColor: pagoInvalido ? '#4A4331' : '#E2C46D',
            alignItems: 'center',
            justifyContent: 'center',
          },
          pressed && !pagoInvalido && { opacity: 0.9 },
        ]}
      >
        <Text
          style={{
            color: pagoInvalido ? '#9CA3AF' : '#141416',
            fontSize: 15,
            fontWeight: '800',
          }}
        >
          Confirmar pago · ${total}
        </Text>
      </Pressable>
    </ScrollView>
  );
};

/* ---------- Vista Cobro Registrado ---------- */

const VistaCobroRegistrado: React.FC<{
  soloProductos?: boolean;
  folio: string;
  sucursal: string;
  clienteNombre: string;
  barberoNombre?: string;
  lineas: LineaOrden[];
  subtotal: number;
  propina: number;
  metodo: string;
  total: number;
  cuentaSellos: CuentaSellos | null;
  ganoPremio: boolean;
  sellosParaPremio: number;
  walletUrl: string | null;
  onGuardarWalletUrl: (url: string) => void;
  onReenviarWhatsApp: () => Promise<boolean>;
  onNuevaVenta: () => void;
}> = ({
  soloProductos = false,
  folio,
  clienteNombre,
  barberoNombre,
  subtotal,
  propina,
  metodo,
  total,
  cuentaSellos,
  ganoPremio,
  sellosParaPremio,
  walletUrl,
  onGuardarWalletUrl,
  onReenviarWhatsApp,
  onNuevaVenta,
}) => {
  const { colors } = useBzTheme();
  const [aviso, setAviso] = useState<string | null>(
    'Ticket enviado a WhatsApp y venta registrada en caja.',
  );
  const [cargandoWallet, setCargandoWallet] = useState(false);

  const manejarAbrirGoogleWallet = async () => {
    if (!cuentaSellos || cargandoWallet) return;
    try {
      setCargandoWallet(true);
      setAviso('Generando pase de Google Wallet...');

      let urlDestino: string | null = walletUrl;
      if (!urlDestino) {
        const res = await fetch(WALLET_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clienteId: cuentaSellos.clienteId,
            nombre: cuentaSellos.nombre,
            sellos: cuentaSellos.sellosAcumulados,
            folio,
          }),
        });
        const data = await res.json();
        if (!data?.ok || typeof data?.url !== 'string') {
          throw new Error(data?.error || 'Respuesta inválida');
        }
        urlDestino = data.url;
        onGuardarWalletUrl(data.url);
      }

      if (!urlDestino) {
        throw new Error('No se obtuvo el enlace del pase');
      }

      await Linking.openURL(urlDestino);
      setAviso('Pase abierto en Google Wallet.');
    } catch {
      setAviso('Error: Verifica que tu celular esté en el mismo Wi-Fi que tu PC (192.168.100.10:3001).');
    } finally {
      setCargandoWallet(false);
    }
  };

  const manejarReenvio = async () => {
    const ok = await onReenviarWhatsApp();
    setAviso(
      ok
        ? 'Abriendo WhatsApp con el ticket…'
        : 'No se pudo abrir WhatsApp en este dispositivo.',
    );
  };

  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingVertical: 20,
        alignItems: 'center',
        gap: 14,
        paddingBottom: 36,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View
        style={{
          width: 62,
          height: 62,
          borderRadius: 31,
          backgroundColor: colors.BzCard,
          borderWidth: 1.5,
          borderColor: colors.BzSuccess,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: colors.BzSuccess, fontSize: 26 }}>✓</Text>
      </View>

      <View style={{ alignItems: 'center', gap: 2 }}>
        <Titulo
          texto={soloProductos ? 'Productos cobrados' : 'Servicio terminado y cobrado'}
          size={21}
        />
        <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
          Folio {folio} · {clienteNombre}
        </Text>
      </View>

      {ganoPremio && !soloProductos && (
        <View
          style={{
            width: '100%',
            padding: 12,
            borderRadius: 12,
            backgroundColor: '#221E14',
            borderWidth: 1,
            borderColor: '#E2C46D',
          }}
        >
          <Text style={{ color: '#E2C46D', fontSize: 13, fontWeight: '700', textAlign: 'center' }}>
            🎉 ¡Completó sus {sellosParaPremio} sellos! Tiene 1 servicio gratis disponible.
          </Text>
        </View>
      )}

      {cuentaSellos && !soloProductos && (
        <View style={{ width: '100%' }}>
          <CuponSellosWalletIntegrado
            clienteId={cuentaSellos.clienteId}
            clienteNombre={cuentaSellos.nombre}
            sellosAcumulados={cuentaSellos.sellosAcumulados}
            sellosParaPremio={sellosParaPremio}
            premiosDisponibles={cuentaSellos.premiosDisponibles}
          />
        </View>
      )}

      <Tarjeta padding={16} style={{ width: '100%' }}>
        <Fila>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
            {soloProductos ? 'Productos' : 'Servicios / Productos'}
          </Text>
          <Text style={{ color: colors.BzText, fontSize: 13 }}>${subtotal}</Text>
        </Fila>
        {!soloProductos && (
          <Fila>
            <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
              Propina {barberoNombre ? `(${barberoNombre})` : ''}
            </Text>
            <Text style={{ color: colors.BzSuccess, fontSize: 13, fontWeight: '600' }}>${propina}</Text>
          </Fila>
        )}
        <Fila>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Método</Text>
          <Text style={{ color: colors.BzText, fontSize: 13 }}>{metodo}</Text>
        </Fila>
        <Divisor />
        <Fila>
          <Text style={{ color: colors.BzText, fontSize: 15, fontWeight: '600' }}>Total</Text>
          <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '600' }}>${total}</Text>
        </Fila>
      </Tarjeta>

      {aviso && <Text style={{ color: colors.BzSuccess, fontSize: 12, textAlign: 'center' }}>{aviso}</Text>}

      <View style={{ width: '100%', gap: 10, marginTop: 4 }}>
        {cuentaSellos && !soloProductos && (
          <Pressable
            disabled={cargandoWallet}
            onPress={manejarAbrirGoogleWallet}
            style={({ pressed }) => [
              {
                height: 48,
                borderRadius: 12,
                backgroundColor: '#141416',
                borderWidth: 1.5,
                borderColor: '#E2C46D',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: cargandoWallet ? 0.6 : 1,
              },
              pressed && !cargandoWallet && { opacity: 0.88 },
            ]}
          >
            <Text style={{ color: '#E2C46D', fontSize: 14, fontWeight: '800' }}>
              {cargandoWallet ? 'Generando pase...' : '💳 Agregar a Google Wallet'}
            </Text>
          </Pressable>
        )}

        <BotonPrimario
          texto="Reenviar ticket por WhatsApp"
          semibold={false}
          onPress={manejarReenvio}
        />
        <BotonSecundario texto="Volver a clientes en caja" height={48} onPress={onNuevaVenta} />
      </View>
    </ScrollView>
  );
};

/* ---------- Corte de Caja (Turno Activo y Supervisión en Vivo) ---------- */

const CardMetricaCaja: React.FC<{ titulo: string; valor: string }> = ({ titulo, valor }) => {
  const { colors } = useBzTheme();
  return (
    <Tarjeta padding={12} radius={12} gap={4} style={{ flex: 1 }}>
      <Text style={{ color: colors.BzMuted, fontSize: 9, letterSpacing: 1 }}>{titulo}</Text>
      <Text style={{ color: colors.BzText, fontSize: 18, fontWeight: '300' }}>{valor}</Text>
    </Tarjeta>
  );
};

const VistaCorteCaja: React.FC<{
  usuario: UsuarioBz;
  sucursalNombre: string;
  soloLectura?: boolean;
  turnoEnVivoActivo?: boolean;
  cajeraActivaNombre?: string;
  horaInicio: string;
  fondoInicial: number;
  efectivo: number;
  tarjeta: number;
  transferencia: number;
  propinas: number;
  gastos: number;
  gastosLista: GastoTurno[];
  movimientos: Movimiento[];
  ventasHoy: VentaDiaRegistro[];
  onAbrirModalGasto: () => void;
  onVerComprobante: (uri: string) => void;
  onCerrarCaja: () => void;
  onVolverPos: () => void;
}> = ({
  usuario,
  sucursalNombre,
  soloLectura = false,
  turnoEnVivoActivo = false,
  cajeraActivaNombre,
  horaInicio,
  fondoInicial,
  efectivo,
  tarjeta,
  transferencia,
  propinas,
  gastos,
  gastosLista,
  movimientos,
  ventasHoy,
  onAbrirModalGasto,
  onVerComprobante,
  onCerrarCaja,
  onVolverPos,
}) => {
  const { colors } = useBzTheme();
  const totalCorteNeto = efectivo + tarjeta + transferencia;
  const totalVentasBrutas = ventasHoy.reduce((acc, v) => acc + v.total, 0);

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16, gap: 12, paddingBottom: 24 }}
      showsVerticalScrollIndicator={false}
    >
      <Volver onPress={onVolverPos} texto="‹ Volver a Caja" />
      <Titulo
        texto={soloLectura ? `Corte en vivo · ${sucursalNombre}` : `Corte de caja · ${sucursalNombre}`}
        size={22}
      />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            borderRadius: 20,
            backgroundColor: colors.BzCard,
            borderWidth: 1,
            borderColor: soloLectura ? '#E2C46D' : colors.BzBorder,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              backgroundColor: soloLectura
                ? turnoEnVivoActivo
                  ? colors.BzSuccess
                  : colors.BzWarning
                : colors.BzSuccess,
            }}
          />
          <Text style={{ color: colors.BzText, fontSize: 11 }}>
            {soloLectura
              ? turnoEnVivoActivo
                ? `Turno en vivo de ${cajeraActivaNombre ?? 'Cajero'} ${horaInicio ? `(desde ${horaInicio})` : ''}`
                : 'Sin turno abierto actualmente'
              : `Turno abierto ${horaInicio ? `desde ${horaInicio}` : ''}`}
          </Text>
        </View>
        <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
          {soloLectura ? `Fondo inicial: $${fondoInicial}` : `${usuario.nombre} · Fondo $${fondoInicial}`}
        </Text>
      </View>

      <View
        style={{
          backgroundColor: '#191711',
          borderRadius: 16,
          borderWidth: 1.5,
          borderColor: '#E2C46D',
          padding: 16,
          gap: 6,
        }}
      >
        <Fila>
          <View>
            <Text style={{ color: '#E2C46D', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 }}>
              TOTAL DEL CORTE DE CAJA
            </Text>
            <Text style={{ color: '#FFFFFF', fontSize: 32, fontWeight: '800', marginTop: 2 }}>
              ${totalCorteNeto}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 3 }}>
            <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
              Ventas cobradas: <Text style={{ color: colors.BzSuccess, fontWeight: '700' }}>+${totalVentasBrutas}</Text>
            </Text>
            <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
              Fondo inicial: <Text style={{ color: colors.BzText, fontWeight: '600' }}>+${fondoInicial}</Text>
            </Text>
            <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
              Gastos turno: <Text style={{ color: colors.BzDanger, fontWeight: '600' }}>-${gastos}</Text>
            </Text>
          </View>
        </Fila>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <CardMetricaCaja titulo="EFECTIVO ESPERADO" valor={`$${efectivo}`} />
        <CardMetricaCaja titulo="TARJETA" valor={`$${tarjeta}`} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <CardMetricaCaja titulo="TRANSFERENCIA" valor={`$${transferencia}`} />
        <CardMetricaCaja titulo="PROPINAS" valor={`$${propinas}`} />
      </View>

      <Etiqueta texto={`VENTAS COBRADAS EN EL TURNO (${ventasHoy.length})`} />
      <Tarjeta padding={12} radius={12} gap={10}>
        {ventasHoy.length === 0 ? (
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Sin ventas registradas en este turno.
          </Text>
        ) : (
          ventasHoy.map((venta, idx) => (
            <View key={venta.id} style={{ gap: 6 }}>
              {idx > 0 && <Divisor />}
              <Fila>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
                    {venta.hora} · {venta.clienteNombre}
                  </Text>
                  <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                    #{venta.folio} · {venta.metodoPago}
                    {venta.barberoNombre ? ` · ${venta.barberoNombre}` : ''}
                  </Text>
                </View>
                <Text style={{ color: colors.BzSuccess, fontSize: 14, fontWeight: '700' }}>
                  +${venta.total}
                </Text>
              </Fila>
              {venta.conceptos.map((c, cIdx) => (
                <Text key={cIdx} style={{ color: colors.BzMuted, fontSize: 11, paddingLeft: 6 }}>
                  • [{c.tipo}] {c.nombre} (${c.precio})
                </Text>
              ))}
            </View>
          ))
        )}
      </Tarjeta>

      <Tarjeta padding={14} radius={12} gap={10}>
        <Fila>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Gastos del turno</Text>
          <Text style={{ color: colors.BzDanger, fontSize: 14, fontWeight: '600' }}>-${gastos}</Text>
        </Fila>

        {gastosLista.length > 0 && (
          <>
            <Divisor />
            {gastosLista.map((g, idx) => (
              <View key={g.id} style={{ gap: 6 }}>
                {idx > 0 && <Divisor />}
                <Fila>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
                      {g.descripcion}
                    </Text>
                    <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                      {g.hora} · Registró: {g.registradoPor}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={{ color: colors.BzDanger, fontSize: 13, fontWeight: '700' }}>
                      -${g.monto}
                    </Text>
                    {g.fotoUri && (
                      <Pressable
                        onPress={() => onVerComprobante(g.fotoUri!)}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: '#221E14',
                          borderWidth: 1,
                          borderColor: '#E2C46D',
                        }}
                      >
                        <Text style={{ color: '#E2C46D', fontSize: 10.5, fontWeight: '700' }}>
                          📷 Ver ticket
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </Fila>
              </View>
            ))}
          </>
        )}
      </Tarjeta>

      <Etiqueta texto="MOVIMIENTOS DE CAJA" />
      <Tarjeta padding={12} radius={12}>
        {movimientos.length === 0 ? (
          <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
            Sin movimientos registrados aún.
          </Text>
        ) : (
          movimientos.map((m, idx) => (
            <View key={m.id} style={{ gap: 8 }}>
              {idx > 0 && <Divisor />}
              <Fila>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ color: colors.BzText, fontSize: 12 }}>{m.desc}</Text>
                  {m.fotoUri && (
                    <Pressable onPress={() => onVerComprobante(m.fotoUri!)} style={{ marginTop: 3 }}>
                      <Text style={{ color: '#E2C46D', fontSize: 11, fontWeight: '600' }}>
                        📷 Ver comprobante adjunto
                      </Text>
                    </Pressable>
                  )}
                </View>
                <Text style={{ color: m.esGasto ? colors.BzDanger : colors.BzSuccess, fontSize: 12, fontWeight: '500' }}>
                  {m.monto}
                </Text>
              </Fila>
            </View>
          ))
        )}
      </Tarjeta>

      {!soloLectura && (
        <>
          <BotonSecundario texto="+ Registrar gasto" onPress={onAbrirModalGasto} />
          <BotonPrimario texto="Cerrar caja y bloquear corte" onPress={onCerrarCaja} />
        </>
      )}
    </ScrollView>
  );
};

/* ---------- Apertura de Turno ("Empezar turno") ---------- */

const VistaAperturaTurno: React.FC<{
  usuario: UsuarioBz;
  iniciandoTurno: boolean;
  ultimoCorteCerrado: CorteCerradoSnapshot | null;
  onVerUltimoCorteCerrado: () => void;
  onEmpezarTurno: (fondo: number) => void;
}> = ({ usuario, iniciandoTurno, ultimoCorteCerrado, onVerUltimoCorteCerrado, onEmpezarTurno }) => {
  const { colors } = useBzTheme();
  const [fondoSel, setFondoSel] = useState(500);

  return (
    <View style={{ flex: 1, paddingHorizontal: 20, paddingVertical: 20, gap: 14 }}>
      <Titulo texto="Control de turno en caja" size={22} />
      <View
        style={{
          alignSelf: 'flex-start',
          borderRadius: 20,
          backgroundColor: colors.BzCard,
          borderWidth: 1,
          borderColor: colors.BzWarning,
          paddingHorizontal: 12,
          paddingVertical: 5,
        }}
      >
        <Text style={{ color: colors.BzWarning, fontSize: 11, fontWeight: '700' }}>
          ● Esperando inicio de turno
        </Text>
      </View>

      <Tarjeta>
        <Fila>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Sucursal</Text>
          <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
            {usuario.sucursal}
          </Text>
        </Fila>
        <Divisor />
        <Fila>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Cajero en turno</Text>
          <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
            {usuario.nombre}
          </Text>
        </Fila>
      </Tarjeta>

      <Etiqueta texto="FONDO INICIAL CONTADO EN CAJA" />
      <Text style={{ color: colors.BzText, fontSize: 34, fontWeight: '700' }}>${fondoSel}</Text>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[0, 300, 500, 1000].map((m) => (
          <ChipTexto
            key={m}
            texto={`$${m}`}
            size={13}
            padH={4}
            padV={8}
            centrado
            style={{ flex: 1 }}
            activo={fondoSel === m}
            onPress={() => setFondoSel(m)}
          />
        ))}
      </View>

      {ultimoCorteCerrado && (
        <View
          style={{
            marginTop: 6,
            padding: 12,
            borderRadius: 12,
            backgroundColor: colors.BzCard,
            borderWidth: 1,
            borderColor: colors.BzBorder,
            gap: 6,
          }}
        >
          <Fila>
            <Text style={{ color: colors.BzMuted, fontSize: 11.5 }}>
              🔒 Último corte cerrado ({ultimoCorteCerrado.horaCierre})
            </Text>
            <Text style={{ color: colors.BzText, fontSize: 12.5, fontWeight: '700' }}>
              ${ultimoCorteCerrado.totalCorteNeto}
            </Text>
          </Fila>
          <Pressable onPress={onVerUltimoCorteCerrado}>
            <Text style={{ color: '#E2C46D', fontSize: 12, fontWeight: '700' }}>
              Ver resumen cerrado (solo lectura) ›
            </Text>
          </Pressable>
        </View>
      )}

      <View style={{ flex: 1 }} />
      <BotonPrimario
        texto={iniciandoTurno ? 'Verificando disponibilidad...' : 'Empezar turno'}
        height={52}
        disabled={iniciandoTurno}
        onPress={() => onEmpezarTurno(fondoSel)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  atencionCardHorizontal: {
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    gap: 14,
  },
  atencionBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 16,
  },
  atencionColCliente: {
    flex: 1.15,
    minWidth: 210,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  atencionColServicio: {
    flex: 1.15,
    minWidth: 210,
    borderLeftWidth: 1,
    paddingLeft: 18,
  },
  atencionColTotal: {
    flex: 1,
    minWidth: 220,
    borderLeftWidth: 1,
    paddingLeft: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  esperaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  esperaCardItem: {
    flex: 1,
    minWidth: 300,
    padding: 16,
    borderRadius: 16,
    gap: 12,
  },
  camaraWrapper: {
    height: 230,
    borderRadius: 16,
    borderWidth: 1.5,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  capaCompleta: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  overlayMira: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
  },
  cuadroMira: {
    width: '82%',
    height: 110,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  laserLinea: {
    width: '90%',
    height: 2,
    opacity: 0.9,
  },
  etiquetaCamaraPill: {
    marginTop: 12,
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  etiquetaCamaraTxt: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '500',
  },
  visorEscaner: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 18,
    alignItems: 'center',
  },
  inputCodigo: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 1,
  },
});