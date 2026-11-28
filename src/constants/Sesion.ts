import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

export enum RolSesion {
  DUENO = 'Dueño',
  ENCARGADO = 'Encargado',
  RECEPCION = 'Recepción/Cajero',
  BARBERO = 'Barbero',
  CLIENTE = 'Cliente',
}

export interface UsuarioBz {
  id: string;
  usuario: string;
  nombre: string;
  iniciales: string;
  contrasena: string;
  pin: string;
  rol: RolSesion;
  sucursal: string;
  activo: boolean;
  comisionServicios: string;
  comisionProductos: string;
}

const STORAGE_USUARIOS_KEY = 'bz_usuarios_sesion_v2';

const inicialesDe = (nombre: string): string =>
  nombre
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

let usuarios: UsuarioBz[] = [];
let sincronizadoInicial = false;

async function guardarUsuariosEnDisco(lista: UsuarioBz[]) {
  try {
    await AsyncStorage.setItem(STORAGE_USUARIOS_KEY, JSON.stringify(lista));
  } catch {}
}

// Hidrata usuarios locales al arrancar
(async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_USUARIOS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const mapa = new Map<string, UsuarioBz>();
        parsed.forEach((u: UsuarioBz) => mapa.set(u.usuario.toLowerCase(), u));
        usuarios.forEach((u) => mapa.set(u.usuario.toLowerCase(), u));
        usuarios = Array.from(mapa.values());
      }
    }
  } catch {}
})();

function filaDBUsuarioAApp(row: any): UsuarioBz {
  return {
    id: row.id,
    usuario: row.usuario,
    nombre: row.nombre,
    iniciales: row.iniciales || inicialesDe(row.nombre || 'BZ'),
    contrasena: row.contrasena,
    pin: row.pin ?? '',
    rol: row.rol as RolSesion,
    sucursal: row.sucursal ?? 'Olivete',
    activo: row.activo !== false,
    comisionServicios: row.comision_servicios ?? '',
    comisionProductos: row.comision_productos ?? '',
  };
}

function usuarioAFilaDB(u: UsuarioBz) {
  return {
    id: u.id,
    usuario: u.usuario,
    nombre: u.nombre,
    iniciales: u.iniciales,
    contrasena: u.contrasena,
    pin: u.pin,
    rol: u.rol,
    sucursal: u.sucursal,
    activo: u.activo,
    comision_servicios: u.comisionServicios,
    comision_productos: u.comisionProductos,
  };
}

export async function sincronizarUsuariosDesdeSupabase(): Promise<UsuarioBz[]> {
  try {
    const { data, error } = await supabase
      .from('usuarios')
      .select('*')
      .order('creado_en', { ascending: true });

    if (!error && data) {
      const mapa = new Map<string, UsuarioBz>();
      usuarios.forEach((loc) => mapa.set(loc.usuario.toLowerCase(), loc));
      data.map(filaDBUsuarioAApp).forEach((rem) => mapa.set(rem.usuario.toLowerCase(), rem));
      usuarios = Array.from(mapa.values());
      await guardarUsuariosEnDisco(usuarios);
      sincronizadoInicial = true;
    }
  } catch (e) {
    console.warn('Error cargando usuarios de Supabase:', e);
  }
  return usuarios;
}

sincronizarUsuariosDesdeSupabase();

supabase
  .channel('usuarios-realtime')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'usuarios' }, (payload) => {
    if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
      const u = filaDBUsuarioAApp(payload.new);
      const idx = usuarios.findIndex((x) => x.usuario.toLowerCase() === u.usuario.toLowerCase());
      if (idx >= 0) usuarios[idx] = u;
      else usuarios.push(u);
      guardarUsuariosEnDisco(usuarios);
    } else if (payload.eventType === 'DELETE' && payload.old?.id) {
      usuarios = usuarios.filter((x) => x.id !== payload.old.id);
      guardarUsuariosEnDisco(usuarios);
    }
  })
  .subscribe();

const siguienteIdBarbero = (): string => {
  const numeros = usuarios
    .map((u) => /^b(\d+)$/.exec(u.id))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
  return `b${Math.max(0, ...numeros) + 1}`;
};

export const RepositorioUsuarios = {
  iniciarSesion(usuario: string, contrasena: string): UsuarioBz | null {
    return (
      usuarios.find(
        (u) =>
          u.activo &&
          u.usuario.toLowerCase() === usuario.trim().toLowerCase() &&
          u.contrasena === contrasena,
      ) || null
    );
  },

  async iniciarSesionAsync(usuario: string, contrasena: string): Promise<UsuarioBz | null> {
    if (!sincronizadoInicial) {
      await sincronizarUsuariosDesdeSupabase();
    }
    const local = this.iniciarSesion(usuario, contrasena);
    if (local) return local;

    const { data, error } = await supabase
      .from('usuarios')
      .select('*')
      .ilike('usuario', usuario.trim())
      .eq('contrasena', contrasena)
      .eq('activo', true)
      .maybeSingle();

    if (!error && data) {
      const u = filaDBUsuarioAApp(data);
      if (!usuarios.some((x) => x.id === u.id)) {
        usuarios.push(u);
        await guardarUsuariosEnDisco(usuarios);
      }
      return u;
    }
    return null;
  },

  porUsuario(usuario: string): UsuarioBz | null {
    return usuarios.find((u) => u.usuario.toLowerCase() === usuario.trim().toLowerCase()) || null;
  },

  porId(id: string): UsuarioBz | null {
    return usuarios.find((u) => u.id === id) || null;
  },

  barberos(sucursal?: string): UsuarioBz[] {
    return usuarios.filter(
      (u) => u.rol === RolSesion.BARBERO && u.activo && (!sucursal || u.sucursal === sucursal),
    );
  },

  crearCuentaCliente(
    nombre: string,
    telefono: string,
    contrasena: string,
  ): { usuario: UsuarioBz | null; error: string | null } {
    const telLimpio = telefono.trim();
    if (usuarios.some((u) => u.usuario === telLimpio)) {
      return { usuario: null, error: 'Ya existe una cuenta con ese teléfono' };
    }
    const nuevo: UsuarioBz = {
      id: `c-${telLimpio}`,
      usuario: telLimpio,
      nombre: nombre.trim(),
      iniciales: inicialesDe(nombre),
      contrasena,
      pin: '',
      rol: RolSesion.CLIENTE,
      sucursal: 'Olivete',
      activo: true,
      comisionServicios: '',
      comisionProductos: '',
    };
    usuarios.push(nuevo);
    guardarUsuariosEnDisco(usuarios);

    supabase.from('usuarios').upsert(usuarioAFilaDB(nuevo)).then(({ error }) => {
      if (error) console.warn('Error guardando cuenta cliente en Supabase:', error.message);
    });

    return { usuario: nuevo, error: null };
  },

  crearPersonal(
    usuario: string,
    nombre: string,
    contrasena: string,
    pin: string,
    rol: RolSesion,
    sucursal: string,
    activo: boolean,
    comisionServicios: string,
    comisionProductos: string,
  ): string | null {
    if (rol === RolSesion.CLIENTE || rol === RolSesion.DUENO) {
      return 'Ese rol no se puede crear desde aquí';
    }
    const usuarioLimpio = usuario.trim().toLowerCase();
    if (usuarios.some((u) => u.usuario.toLowerCase() === usuarioLimpio)) {
      return 'Ese usuario ya existe';
    }
    const nuevo: UsuarioBz = {
      id: rol === RolSesion.BARBERO ? siguienteIdBarbero() : usuarioLimpio,
      usuario: usuarioLimpio,
      nombre: nombre.trim(),
      iniciales: inicialesDe(nombre),
      contrasena,
      pin,
      rol,
      sucursal,
      activo,
      comisionServicios,
      comisionProductos,
    };
    usuarios.push(nuevo);
    guardarUsuariosEnDisco(usuarios);

    supabase.from('usuarios').upsert(usuarioAFilaDB(nuevo)).then(({ error }) => {
      if (error) console.warn('Error guardando personal en Supabase:', error.message);
    });

    return null;
  },
};

export const getUsuariosDemoPorRol = (): UsuarioBz[] => {
  return [...usuarios];
};