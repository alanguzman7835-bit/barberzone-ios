import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useCatalogoConfig } from './CatalogoConfigContext';
import { RolSesion } from './Sesion';

export type DiaSemana = 'Lun' | 'Mar' | 'Mié' | 'Jue' | 'Vie' | 'Sáb' | 'Dom';
export const DIAS_SEMANA: DiaSemana[] = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export type TurnoCodigo =
  | 'Matutino (09:00 - 16:00)'
  | 'Vespertino (14:00 - 21:00)'
  | 'Completo (10:00 - 20:00)'
  | 'Descanso'
  | 'Permiso';

export interface HorarioSemanalEmpleado {
  empleadoId: string;
  nombre: string;
  rol: 'BARBERO' | 'CAJERO';
  rolSesion: RolSesion;
  sucursal: string;
  turnos: Record<DiaSemana, TurnoCodigo>;
}

export interface PermisoEmpleado {
  id: string;
  empleadoId: string;
  empleadoNombre: string;
  rolEtiqueta: string;
  sucursal: string;
  fechaTexto: string;
  esHoy: boolean;
  tipo: 'Día completo' | 'Medio turno' | 'Permiso por horas';
  motivo: string;
  estado: 'Aprobado' | 'Pendiente';
}

interface HorariosContextValue {
  semanaEtiqueta: string;
  setSemanaEtiqueta: (s: string) => void;
  horariosBarberos: HorarioSemanalEmpleado[];
  horariosCajeros: HorarioSemanalEmpleado[];
  ultimaActualizacionBarberos: string;
  ultimaActualizacionCajeros: string;
  actualizarTurnoEmpleado: (
    grupo: 'BARBERO' | 'CAJERO',
    empleadoId: string,
    dia: DiaSemana,
    turno: TurnoCodigo,
  ) => void;
  reemplazarHorariosGrupo: (
    grupo: 'BARBERO' | 'CAJERO',
    lista: HorarioSemanalEmpleado[],
    nuevaSemana?: string,
  ) => void;
  registrarIntegranteEnHorarios: (datos: {
    empleadoId?: string;
    nombre: string;
    rol: RolSesion;
    sucursal: string;
  }) => void;
  cambiarRolIntegrante: (empleadoId: string, nuevoRol: RolSesion) => void;
  permisos: PermisoEmpleado[];
  agregarPermiso: (nuevo: Omit<PermisoEmpleado, 'id'>) => void;
  editarPermiso: (id: string, cambios: Partial<Omit<PermisoEmpleado, 'id'>>) => void;
  eliminarPermiso: (id: string) => void;
}

const TURNOS_BASE_DEFAULT: Record<DiaSemana, TurnoCodigo> = {
  Lun: 'Matutino (09:00 - 16:00)',
  Mar: 'Matutino (09:00 - 16:00)',
  Mié: 'Descanso',
  Jue: 'Completo (10:00 - 20:00)',
  Vie: 'Completo (10:00 - 20:00)',
  Sáb: 'Completo (10:00 - 20:00)',
  Dom: 'Matutino (09:00 - 16:00)',
};

const STORAGE_TURNOS_KEY = 'bz_turnos_por_empleado_v2';
const STORAGE_PERMISOS_KEY = 'bz_permisos_equipo_v2';

const normalizarRol = (rol?: string): string =>
  (rol ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

const HorariosContext = createContext<HorariosContextValue | null>(null);

export const HorariosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { empleados } = useCatalogoConfig();
  const [semanaEtiqueta, setSemanaEtiqueta] = useState('Semana actual (Lun - Dom)');
  const [turnosPorNombre, setTurnosPorNombre] = useState<Record<string, Record<DiaSemana, TurnoCodigo>>>({});
  const [extrasManuales, setExtrasManuales] = useState<HorarioSemanalEmpleado[]>([]);
  const [ultimaActualizacionBarberos, setUltimaActualizacionBarberos] = useState('Sincronizado');
  const [ultimaActualizacionCajeros, setUltimaActualizacionCajeros] = useState('Sincronizado');
  const [permisos, setPermisos] = useState<PermisoEmpleado[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [rawTurnos, rawPermisos] = await Promise.all([
          AsyncStorage.getItem(STORAGE_TURNOS_KEY),
          AsyncStorage.getItem(STORAGE_PERMISOS_KEY),
        ]);
        if (rawTurnos) setTurnosPorNombre(JSON.parse(rawTurnos));
        if (rawPermisos) setPermisos(JSON.parse(rawPermisos));
      } catch {}
    })();
  }, []);

  const guardarTurnos = async (nuevoMapa: Record<string, Record<DiaSemana, TurnoCodigo>>) => {
    try {
      await AsyncStorage.setItem(STORAGE_TURNOS_KEY, JSON.stringify(nuevoMapa));
    } catch {}
  };

  // Deriva horariosBarberos y horariosCajeros incluyendo Recepcionista / Recepción / Cajero / Encargado
  const { horariosBarberos, horariosCajeros } = useMemo(() => {
    const listaBarberos: HorarioSemanalEmpleado[] = [];
    const listaCajeros: HorarioSemanalEmpleado[] = [];
    const vistos = new Set<string>();

    empleados.forEach((emp) => {
      if (!emp.activo) return;
      const key = emp.nombre.trim().toLowerCase();
      if (vistos.has(key)) return;
      vistos.add(key);

      const turnos = turnosPorNombre[key] || turnosPorNombre[emp.id] || { ...TURNOS_BASE_DEFAULT };
      const rolNorm = normalizarRol(emp.rol);

      if (rolNorm.includes('barber')) {
        listaBarberos.push({
          empleadoId: emp.id,
          nombre: emp.nombre,
          rol: 'BARBERO',
          rolSesion: RolSesion.BARBERO,
          sucursal: emp.sucursal || 'Olivete',
          turnos,
        });
      } else if (
        rolNorm.includes('recep') ||
        rolNorm.includes('caj') ||
        rolNorm.includes('encarg')
      ) {
        listaCajeros.push({
          empleadoId: emp.id,
          nombre: emp.nombre,
          rol: 'CAJERO',
          rolSesion: rolNorm.includes('encarg') ? RolSesion.ENCARGADO : RolSesion.RECEPCION,
          sucursal: emp.sucursal || 'Olivete',
          turnos,
        });
      }
    });

    extrasManuales.forEach((ex) => {
      const key = ex.nombre.trim().toLowerCase();
      if (vistos.has(key)) return;
      vistos.add(key);
      const turnos = turnosPorNombre[key] || ex.turnos;
      if (ex.rol === 'BARBERO') listaBarberos.push({ ...ex, turnos });
      else listaCajeros.push({ ...ex, turnos });
    });

    return { horariosBarberos: listaBarberos, horariosCajeros: listaCajeros };
  }, [empleados, turnosPorNombre, extrasManuales]);

  const actualizarTurnoEmpleado = (
    grupo: 'BARBERO' | 'CAJERO',
    empleadoId: string,
    dia: DiaSemana,
    turno: TurnoCodigo,
  ) => {
    const ahora = new Date();
    const hora = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;

    const lista = grupo === 'BARBERO' ? horariosBarberos : horariosCajeros;
    const emp = lista.find((e) => e.empleadoId === empleadoId);
    const key = emp ? emp.nombre.trim().toLowerCase() : empleadoId;

    setTurnosPorNombre((prev) => {
      const actual = prev[key] || emp?.turnos || { ...TURNOS_BASE_DEFAULT };
      const nuevoMapa = {
        ...prev,
        [key]: { ...actual, [dia]: turno },
      };
      guardarTurnos(nuevoMapa);
      return nuevoMapa;
    });

    if (grupo === 'BARBERO') setUltimaActualizacionBarberos(`Hoy · ${hora}`);
    else setUltimaActualizacionCajeros(`Hoy · ${hora}`);
  };

  const reemplazarHorariosGrupo = (
    grupo: 'BARBERO' | 'CAJERO',
    lista: HorarioSemanalEmpleado[],
    nuevaSemana?: string,
  ) => {
    if (nuevaSemana) setSemanaEtiqueta(nuevaSemana);
    setTurnosPorNombre((prev) => {
      const nuevoMapa = { ...prev };
      lista.forEach((item) => {
        nuevoMapa[item.nombre.trim().toLowerCase()] = item.turnos;
      });
      guardarTurnos(nuevoMapa);
      return nuevoMapa;
    });
    setExtrasManuales((prev) => {
      const otros = prev.filter((e) => e.rol !== grupo);
      return [...otros, ...lista];
    });
  };

  const registrarIntegranteEnHorarios = (datos: {
    empleadoId?: string;
    nombre: string;
    rol: RolSesion;
    sucursal: string;
  }) => {
    const id = datos.empleadoId || `emp-${Date.now()}`;
    const esBarbero = normalizarRol(datos.rol).includes('barber');
    setExtrasManuales((prev) => {
      if (prev.some((e) => e.nombre.trim().toLowerCase() === datos.nombre.trim().toLowerCase())) {
        return prev;
      }
      return [
        ...prev,
        {
          empleadoId: id,
          nombre: datos.nombre.trim(),
          rol: esBarbero ? 'BARBERO' : 'CAJERO',
          rolSesion: datos.rol,
          sucursal: datos.sucursal || 'Olivete',
          turnos: { ...TURNOS_BASE_DEFAULT },
        },
      ];
    });
  };

  const cambiarRolIntegrante = (empleadoId: string, nuevoRol: RolSesion) => {
    setExtrasManuales((prev) =>
      prev.map((e) =>
        e.empleadoId === empleadoId
          ? {
              ...e,
              rol: normalizarRol(nuevoRol).includes('barber') ? 'BARBERO' : 'CAJERO',
              rolSesion: nuevoRol,
            }
          : e,
      ),
    );
  };

  const agregarPermiso = (nuevo: Omit<PermisoEmpleado, 'id'>) => {
    const id = `perm-${Date.now()}`;
    setPermisos((prev) => {
      const act = [{ id, ...nuevo }, ...prev];
      AsyncStorage.setItem(STORAGE_PERMISOS_KEY, JSON.stringify(act));
      return act;
    });
  };

  const editarPermiso = (id: string, cambios: Partial<Omit<PermisoEmpleado, 'id'>>) => {
    setPermisos((prev) => {
      const act = prev.map((p) => (p.id === id ? { ...p, ...cambios } : p));
      AsyncStorage.setItem(STORAGE_PERMISOS_KEY, JSON.stringify(act));
      return act;
    });
  };

  const eliminarPermiso = (id: string) => {
    setPermisos((prev) => {
      const act = prev.filter((p) => p.id !== id);
      AsyncStorage.setItem(STORAGE_PERMISOS_KEY, JSON.stringify(act));
      return act;
    });
  };

  return (
    <HorariosContext.Provider
      value={{
        semanaEtiqueta,
        setSemanaEtiqueta,
        horariosBarberos,
        horariosCajeros,
        ultimaActualizacionBarberos,
        ultimaActualizacionCajeros,
        actualizarTurnoEmpleado,
        reemplazarHorariosGrupo,
        registrarIntegranteEnHorarios,
        cambiarRolIntegrante,
        permisos,
        agregarPermiso,
        editarPermiso,
        eliminarPermiso,
      }}
    >
      {children}
    </HorariosContext.Provider>
  );
};

export const useHorarios = (): HorariosContextValue => {
  const ctx = useContext(HorariosContext);
  if (!ctx) {
    throw new Error('useHorarios debe usarse dentro de <HorariosProvider>');
  }
  return ctx;
};