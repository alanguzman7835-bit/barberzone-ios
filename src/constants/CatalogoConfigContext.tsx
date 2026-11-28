import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export type ProductoDB = {
  id: string;
  nombre: string;
  categoria: string;
  precio: number;
  stock: number;
  stockMinimo: number;
  sucursal: string;
  imagenUrl: string;
  imagenes?: string[];
  activo: boolean;
};

export type EmpleadoDB = {
  id: string;
  nombre: string;
  usuario: string;
  rol: string;
  sucursal: string;
  telefono: string;
  comisionPct: number;
  activo: boolean;
};

export type SlideHero = {
  id: string;
  titulo: string;
  imagenUrl: string;
};

export type ImagenSeccion = {
  clave: string;
  tituloSeccion: string;
  descripcion: string;
  imagenUrl: string;
};

type ResultadoOperacion = {
  ok: boolean;
  error?: string;
};

type NuevoProductoInput = Omit<ProductoDB, 'id'> & {
  id?: string;
};

type NuevoEmpleadoInput = Omit<EmpleadoDB, 'id'> & {
  id?: string;
};

type CatalogoConfigContextType = {
  productos: ProductoDB[];
  agregarProducto: (nuevo: NuevoProductoInput) => Promise<ResultadoOperacion>;
  actualizarProducto: (
    id: string,
    cambios: Partial<ProductoDB>,
  ) => Promise<ResultadoOperacion>;
  eliminarProducto: (id: string) => Promise<ResultadoOperacion>;
  vaciarProductos: () => Promise<ResultadoOperacion>;
  recargarProductos: () => Promise<void>;

  empleados: EmpleadoDB[];
  tablaEmpleadosDetectada: string;
  recargarEmpleados: () => Promise<void>;
  agregarEmpleado: (nuevo: NuevoEmpleadoInput) => Promise<ResultadoOperacion>;
  actualizarEmpleado: (
    id: string,
    cambios: Partial<EmpleadoDB>,
  ) => Promise<ResultadoOperacion>;
  eliminarEmpleado: (id: string) => Promise<ResultadoOperacion>;

  slidesHero: SlideHero[];
  agregarSlideHero: (titulo: string, imagenUrl: string) => Promise<void>;
  actualizarSlideHero: (
    id: string,
    cambios: Partial<Omit<SlideHero, 'id'>>,
  ) => Promise<void>;
  eliminarSlideHero: (id: string) => Promise<void>;

  imagenesSecciones: ImagenSeccion[];
  actualizarImagenSeccion: (clave: string, imagenUrl: string) => Promise<void>;
  obtenerImagenSeccion: (clave: string) => string;

  imagenesServicios: Record<string, string>;
  actualizarImagenServicio: (clave: string, imagenUrl: string) => Promise<void>;

  subiendoImagen: boolean;
};

const BUCKET_PRODUCTOS = 'productos-imagenes';
const MAX_IMAGENES_PRODUCTO = 10;
const TABLAS_EMPLEADOS_CANDIDATAS = [
  'empleados',
  'barberos',
  'usuarios',
  'personal',
  'integrantes',
  'profiles',
];

const SLIDES_INICIALES: SlideHero[] = [
  {
    id: 'slide-1',
    titulo: 'Cortes de precisión',
    imagenUrl:
      'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=900',
  },
  {
    id: 'slide-2',
    titulo: 'Ritual de barba',
    imagenUrl:
      'https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=900',
  },
];

const SECCIONES_INICIALES: ImagenSeccion[] = [
  {
    clave: 'TIENDA_PORTADA',
    tituloSeccion: 'Banner Principal de Tienda',
    descripcion: 'Encabezado superior en la vista de Tienda del Cliente',
    imagenUrl:
      'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?w=900',
  },
  {
    clave: 'LEALTAD_FONDO',
    tituloSeccion: 'Tarjeta Comunidad / Lealtad',
    descripcion: 'Banner inferior en la pantalla de Inicio del Cliente',
    imagenUrl:
      'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=900',
  },
];

const SERVICIOS_INICIALES: Record<string, string> = {
  'Corte de pelo':
    'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=800',
  'Arreglo de barba':
    'https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=800',
  'Corte + Barba':
    'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=800',
  'Afeitado de barba':
    'https://images.unsplash.com/photo-1532710093739-9470acff878f?w=800',
};

function generarUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function esUriLocal(uri: string): boolean {
  return (
    uri.startsWith('file://') ||
    uri.startsWith('blob:') ||
    uri.startsWith('data:') ||
    uri.startsWith('content://')
  );
}

function esRolDeEquipo(rol: unknown): boolean {
  const r = String(rol ?? '').trim().toLowerCase();
  return r.length > 0 && r !== 'cliente';
}

function normalizarProductoRow(row: Record<string, unknown>): ProductoDB {
  const imagenPrincipal =
    typeof row.imagen_url === 'string' && row.imagen_url
      ? row.imagen_url
      : typeof row.imagenUrl === 'string' && row.imagenUrl
      ? row.imagenUrl
      : 'https://images.unsplash.com/photo-1626808642875-0aa545482dfb?w=600';

  let galeria: string[] = [];
  if (Array.isArray(row.imagenes)) {
    galeria = row.imagenes.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0,
    );
  } else if (typeof row.imagenes === 'string') {
    try {
      const parsed = JSON.parse(row.imagenes);
      if (Array.isArray(parsed)) {
        galeria = parsed.filter(
          (item): item is string =>
            typeof item === 'string' && item.trim().length > 0,
        );
      }
    } catch {
      galeria = [];
    }
  }

  if (galeria.length === 0 && imagenPrincipal) {
    galeria = [imagenPrincipal];
  }

  return {
    id: String(row.id ?? generarUUID()),
    nombre: String(row.nombre ?? 'Producto'),
    categoria: String(row.categoria ?? 'General'),
    precio: Number(row.precio ?? 0),
    stock: Number(row.stock ?? 0),
    stockMinimo: Number(row.stock_minimo ?? row.stockMinimo ?? 5),
    sucursal: String(row.sucursal ?? 'Olivete'),
    imagenUrl: galeria[0] || imagenPrincipal,
    imagenes: galeria.slice(0, MAX_IMAGENES_PRODUCTO),
    activo: row.activo !== false,
  };
}

function normalizarEmpleadoRow(row: Record<string, unknown>): EmpleadoDB {
  return {
    id: String(row.id ?? generarUUID()),
    nombre: String(
      row.nombre ?? row.full_name ?? row.name ?? row.usuario ?? 'Sin nombre',
    ),
    usuario: String(row.usuario ?? row.email ?? row.username ?? ''),
    rol: String(row.rol ?? row.role ?? row.puesto ?? 'Barbero'),
    sucursal: String(row.sucursal ?? row.branch ?? 'Olivete'),
    telefono: String(row.telefono ?? row.phone ?? ''),
    comisionPct: Number(
      row.comision_pct ?? row.comisionPct ?? row.comision ?? 40,
    ),
    activo: row.activo !== false && row.active !== false,
  };
}

const CatalogoConfigContext = createContext<CatalogoConfigContextType | null>(
  null,
);

export const CatalogoConfigProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [productos, setProductos] = useState<ProductoDB[]>([]);
  const [empleados, setEmpleados] = useState<EmpleadoDB[]>([]);
  const [tablaEmpleadosDetectada, setTablaEmpleadosDetectada] =
    useState<string>('empleados');
  const tablaEmpleadosRef = useRef<string>('empleados');
  const columnasEmpleadosRef = useRef<Set<string>>(new Set());

  const [slidesHero, setSlidesHero] = useState<SlideHero[]>(SLIDES_INICIALES);
  const [imagenesSecciones, setImagenesSecciones] =
    useState<ImagenSeccion[]>(SECCIONES_INICIALES);
  const [imagenesServicios, setImagenesServicios] =
    useState<Record<string, string>>(SERVICIOS_INICIALES);
  const [subiendoImagen, setSubiendoImagen] = useState(false);

  const subirImagenSiEsLocal = useCallback(
    async (uri: string, carpeta = 'productos'): Promise<string> => {
      if (!uri || !esUriLocal(uri)) return uri;

      try {
        const response = await fetch(uri);
        const blob = await response.blob();
        const mime = blob.type || 'image/jpeg';
        const ext = mime.includes('png')
          ? 'png'
          : mime.includes('webp')
          ? 'webp'
          : mime.includes('gif')
          ? 'gif'
          : 'jpg';

        const nombreArchivo = `${carpeta}/${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}.${ext}`;

        const { error: uploadError } = await supabase.storage
          .from(BUCKET_PRODUCTOS)
          .upload(nombreArchivo, blob, {
            contentType: mime,
            upsert: true,
          });

        if (uploadError) {
          if (Platform.OS === 'web' && uri.startsWith('data:')) {
            return uri;
          }
          throw new Error(`Error al subir imagen: ${uploadError.message}`);
        }

        const { data: publicUrlData } = supabase.storage
          .from(BUCKET_PRODUCTOS)
          .getPublicUrl(nombreArchivo);

        return publicUrlData.publicUrl;
      } catch (err) {
        if (Platform.OS === 'web' && uri.startsWith('data:')) {
          return uri;
        }
        throw err;
      }
    },
    [],
  );

  const recargarProductos = useCallback(async () => {
    const { data, error } = await supabase
      .from('productos')
      .select('*')
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      setProductos(
        data.map((row) => normalizarProductoRow(row as Record<string, unknown>)),
      );
    }
  }, []);

  const recargarEmpleados = useCallback(async () => {
    let tablaVaciaValida: string | null = null;

    for (const tabla of TABLAS_EMPLEADOS_CANDIDATAS) {
      const { data, error } = await supabase.from(tabla).select('*');

      if (!error && Array.isArray(data)) {
        if (data.length > 0) {
          tablaEmpleadosRef.current = tabla;
          setTablaEmpleadosDetectada(tabla);
          columnasEmpleadosRef.current = new Set(
            Object.keys(data[0] as Record<string, unknown>),
          );

          const soloEquipo = data
            .map((row) =>
              normalizarEmpleadoRow(row as Record<string, unknown>),
            )
            .filter((emp) => esRolDeEquipo(emp.rol))
            .sort((a, b) => a.nombre.localeCompare(b.nombre));

          setEmpleados(soloEquipo);
          return;
        }

        if (!tablaVaciaValida) {
          tablaVaciaValida = tabla;
        }
      }
    }

    if (tablaVaciaValida) {
      tablaEmpleadosRef.current = tablaVaciaValida;
      setTablaEmpleadosDetectada(tablaVaciaValida);
      setEmpleados([]);
    }
  }, []);

  useEffect(() => {
    void recargarProductos();
    void recargarEmpleados();

    const canalProductos = supabase
      .channel('productos-db-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'productos' },
        () => {
          void recargarProductos();
        },
      )
      .subscribe();

    const canalesEmpleados = TABLAS_EMPLEADOS_CANDIDATAS.map((tabla) =>
      supabase
        .channel(`equipo-db-realtime-${tabla}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: tabla },
          () => {
            void recargarEmpleados();
          },
        )
        .subscribe(),
    );

    return () => {
      void supabase.removeChannel(canalProductos);
      canalesEmpleados.forEach((ch) => {
        void supabase.removeChannel(ch);
      });
    };
  }, [recargarProductos, recargarEmpleados]);

  const agregarProducto = async (
    nuevo: NuevoProductoInput,
  ): Promise<ResultadoOperacion> => {
    setSubiendoImagen(true);
    try {
      const idFinal = nuevo.id || generarUUID();

      const listaCruda =
        Array.isArray(nuevo.imagenes) && nuevo.imagenes.length > 0
          ? nuevo.imagenes
          : nuevo.imagenUrl
          ? [nuevo.imagenUrl]
          : [];

      const recortada = listaCruda.slice(0, MAX_IMAGENES_PRODUCTO);
      const urlsSubidas: string[] = [];

      for (const uri of recortada) {
        const urlPublica = await subirImagenSiEsLocal(uri, 'productos');
        if (urlPublica) urlsSubidas.push(urlPublica);
      }

      const portadaFinal =
        urlsSubidas[0] ||
        'https://images.unsplash.com/photo-1626808642875-0aa545482dfb?w=600';

      const galeriaFinal =
        urlsSubidas.length > 0 ? urlsSubidas : [portadaFinal];

      const payloadDB = {
        id: idFinal,
        nombre: nuevo.nombre,
        categoria: nuevo.categoria,
        precio: nuevo.precio,
        stock: nuevo.stock,
        stock_minimo: nuevo.stockMinimo,
        sucursal: nuevo.sucursal,
        imagen_url: portadaFinal,
        imagenes: galeriaFinal,
        activo: nuevo.activo ?? true,
        updated_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('productos')
        .upsert(payloadDB, { onConflict: 'id' })
        .select()
        .single();

      if (error) {
        return { ok: false, error: error.message };
      }

      const productoGuardado = data
        ? normalizarProductoRow(data as Record<string, unknown>)
        : {
            id: idFinal,
            nombre: nuevo.nombre,
            categoria: nuevo.categoria,
            precio: nuevo.precio,
            stock: nuevo.stock,
            stockMinimo: nuevo.stockMinimo,
            sucursal: nuevo.sucursal,
            imagenUrl: portadaFinal,
            imagenes: galeriaFinal,
            activo: nuevo.activo ?? true,
          };

      setProductos((prev) => [
        productoGuardado,
        ...prev.filter((p) => p.id !== productoGuardado.id),
      ]);

      return { ok: true };
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Error inesperado al guardar el producto.';
      return { ok: false, error: msg };
    } finally {
      setSubiendoImagen(false);
    }
  };

  const actualizarProducto = async (
    id: string,
    cambios: Partial<ProductoDB>,
  ): Promise<ResultadoOperacion> => {
    const previos = productos;
    setProductos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...cambios } : p)),
    );

    try {
      const payloadUpdate: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      if (cambios.nombre !== undefined) payloadUpdate.nombre = cambios.nombre;
      if (cambios.categoria !== undefined)
        payloadUpdate.categoria = cambios.categoria;
      if (cambios.precio !== undefined) payloadUpdate.precio = cambios.precio;
      if (cambios.stock !== undefined) payloadUpdate.stock = cambios.stock;
      if (cambios.stockMinimo !== undefined)
        payloadUpdate.stock_minimo = cambios.stockMinimo;
      if (cambios.sucursal !== undefined)
        payloadUpdate.sucursal = cambios.sucursal;
      if (cambios.activo !== undefined) payloadUpdate.activo = cambios.activo;

      if (cambios.imagenes !== undefined) {
        setSubiendoImagen(true);
        const subidas: string[] = [];
        for (const uri of cambios.imagenes.slice(0, MAX_IMAGENES_PRODUCTO)) {
          subidas.push(await subirImagenSiEsLocal(uri, 'productos'));
        }
        payloadUpdate.imagenes = subidas;
        if (subidas[0]) {
          payloadUpdate.imagen_url = subidas[0];
        }
      } else if (cambios.imagenUrl !== undefined) {
        setSubiendoImagen(true);
        payloadUpdate.imagen_url = await subirImagenSiEsLocal(
          cambios.imagenUrl,
          'productos',
        );
      }

      const { error } = await supabase
        .from('productos')
        .update(payloadUpdate)
        .eq('id', id);

      if (error) {
        setProductos(previos);
        return { ok: false, error: error.message };
      }

      await recargarProductos();
      return { ok: true };
    } catch (err: unknown) {
      setProductos(previos);
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar el producto.';
      return { ok: false, error: msg };
    } finally {
      setSubiendoImagen(false);
    }
  };

  const eliminarProducto = async (id: string): Promise<ResultadoOperacion> => {
    const previos = productos;
    setProductos((prev) => prev.filter((p) => p.id !== id));

    const { error } = await supabase.from('productos').delete().eq('id', id);
    if (error) {
      setProductos(previos);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  };

  const vaciarProductos = async (): Promise<ResultadoOperacion> => {
    const previos = productos;
    setProductos([]);

    const { error } = await supabase
      .from('productos')
      .delete()
      .not('id', 'is', null);

    if (error) {
      setProductos(previos);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  };

  const construirPayloadEmpleado = (
    datos: Partial<EmpleadoDB>,
    incluirId?: string,
  ): Record<string, unknown> => {
    const cols = columnasEmpleadosRef.current;
    const tieneCols = cols.size > 0;
    const payload: Record<string, unknown> = {};

    if (incluirId) {
      payload.id = incluirId;
    }

    if (datos.nombre !== undefined) {
      const colNombre =
        tieneCols && cols.has('full_name') && !cols.has('nombre')
          ? 'full_name'
          : tieneCols && cols.has('name') && !cols.has('nombre')
          ? 'name'
          : 'nombre';
      payload[colNombre] = datos.nombre.trim();
    }

    if (datos.usuario !== undefined) {
      const colUsuario =
        tieneCols && cols.has('email') && !cols.has('usuario')
          ? 'email'
          : tieneCols && cols.has('username') && !cols.has('usuario')
          ? 'username'
          : 'usuario';
      payload[colUsuario] = datos.usuario.trim();
    }

    if (datos.rol !== undefined) {
      const colRol =
        tieneCols && cols.has('role') && !cols.has('rol')
          ? 'role'
          : tieneCols && cols.has('puesto') && !cols.has('rol')
          ? 'puesto'
          : 'rol';
      payload[colRol] = datos.rol;
    }

    if (datos.sucursal !== undefined) {
      const colSucursal =
        tieneCols && cols.has('branch') && !cols.has('sucursal')
          ? 'branch'
          : 'sucursal';
      payload[colSucursal] = datos.sucursal;
    }

    if (datos.telefono !== undefined) {
      const colTel =
        tieneCols && cols.has('phone') && !cols.has('telefono')
          ? 'phone'
          : 'telefono';
      payload[colTel] = datos.telefono.trim();
    }

    if (datos.comisionPct !== undefined) {
      const colCom =
        tieneCols && cols.has('comision') && !cols.has('comision_pct')
          ? 'comision'
          : 'comision_pct';
      payload[colCom] = Number(datos.comisionPct);
    }

    if (datos.activo !== undefined) {
      const colAct =
        tieneCols && cols.has('active') && !cols.has('activo')
          ? 'active'
          : 'activo';
      payload[colAct] = datos.activo;
    }

    return payload;
  };

  const agregarEmpleado = async (
    nuevo: NuevoEmpleadoInput,
  ): Promise<ResultadoOperacion> => {
    const tabla = tablaEmpleadosRef.current || 'empleados';
    const idFinal = nuevo.id || generarUUID();
    const rolFinal = esRolDeEquipo(nuevo.rol) ? nuevo.rol : 'Barbero';
    const usuarioGenerado =
      nuevo.usuario.trim() ||
      nuevo.nombre
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '.')
        .replace(/[^a-z0-9.]/g, '');

    const payloadDB = construirPayloadEmpleado(
      {
        nombre: nuevo.nombre,
        usuario: usuarioGenerado,
        rol: rolFinal,
        sucursal: nuevo.sucursal || 'Olivete',
        telefono: nuevo.telefono || '',
        comisionPct: nuevo.comisionPct ?? 40,
        activo: nuevo.activo ?? true,
      },
      idFinal,
    );

    const { data, error } = await supabase
      .from(tabla)
      .upsert(payloadDB, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      return { ok: false, error: error.message };
    }

    const empleadoGuardado = data
      ? normalizarEmpleadoRow(data as Record<string, unknown>)
      : {
          id: idFinal,
          nombre: nuevo.nombre.trim(),
          usuario: usuarioGenerado,
          rol: rolFinal,
          sucursal: nuevo.sucursal || 'Olivete',
          telefono: nuevo.telefono.trim(),
          comisionPct: Number(nuevo.comisionPct ?? 40),
          activo: nuevo.activo ?? true,
        };

    if (esRolDeEquipo(empleadoGuardado.rol)) {
      setEmpleados((prev) =>
        [
          ...prev.filter((e) => e.id !== empleadoGuardado.id),
          empleadoGuardado,
        ].sort((a, b) => a.nombre.localeCompare(b.nombre)),
      );
    }

    return { ok: true };
  };

  const actualizarEmpleado = async (
    id: string,
    cambios: Partial<EmpleadoDB>,
  ): Promise<ResultadoOperacion> => {
    const tabla = tablaEmpleadosRef.current || 'empleados';
    const previos = empleados;

    setEmpleados((prev) =>
      prev
        .map((e) => (e.id === id ? { ...e, ...cambios } : e))
        .filter((e) => esRolDeEquipo(e.rol)),
    );

    const payload = construirPayloadEmpleado(cambios);

    const { error } = await supabase.from(tabla).update(payload).eq('id', id);

    if (error) {
      setEmpleados(previos);
      return { ok: false, error: error.message };
    }

    await recargarEmpleados();
    return { ok: true };
  };

  const eliminarEmpleado = async (id: string): Promise<ResultadoOperacion> => {
    const tabla = tablaEmpleadosRef.current || 'empleados';
    const previos = empleados;
    setEmpleados((prev) => prev.filter((e) => e.id !== id));

    const { error } = await supabase.from(tabla).delete().eq('id', id);
    if (error) {
      setEmpleados(previos);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  };

  const agregarSlideHero = async (titulo: string, imagenUrl: string) => {
    setSubiendoImagen(true);
    try {
      const urlFinal = await subirImagenSiEsLocal(imagenUrl, 'cms');
      const nuevoSlide: SlideHero = {
        id: generarUUID(),
        titulo: titulo.trim() || 'Promoción BarberZone',
        imagenUrl:
          urlFinal ||
          'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=900',
      };
      setSlidesHero((prev) => [...prev, nuevoSlide]);
    } finally {
      setSubiendoImagen(false);
    }
  };

  const actualizarSlideHero = async (
    id: string,
    cambios: Partial<Omit<SlideHero, 'id'>>,
  ) => {
    setSubiendoImagen(true);
    try {
      const urlFinal = cambios.imagenUrl
        ? await subirImagenSiEsLocal(cambios.imagenUrl, 'cms')
        : undefined;
      setSlidesHero((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                ...cambios,
                ...(urlFinal ? { imagenUrl: urlFinal } : {}),
              }
            : s,
        ),
      );
    } finally {
      setSubiendoImagen(false);
    }
  };

  const eliminarSlideHero = async (id: string) => {
    setSlidesHero((prev) => prev.filter((s) => s.id !== id));
  };

  const actualizarImagenSeccion = async (clave: string, imagenUrl: string) => {
    setSubiendoImagen(true);
    try {
      const urlFinal = await subirImagenSiEsLocal(imagenUrl, 'cms');
      setImagenesSecciones((prev) =>
        prev.map((sec) =>
          sec.clave === clave ? { ...sec, imagenUrl: urlFinal } : sec,
        ),
      );
    } finally {
      setSubiendoImagen(false);
    }
  };

  const obtenerImagenSeccion = useCallback(
    (clave: string) =>
      imagenesSecciones.find((s) => s.clave === clave)?.imagenUrl ?? '',
    [imagenesSecciones],
  );

  const actualizarImagenServicio = async (clave: string, imagenUrl: string) => {
    setSubiendoImagen(true);
    try {
      const urlFinal = await subirImagenSiEsLocal(imagenUrl, 'servicios');
      setImagenesServicios((prev) => ({ ...prev, [clave]: urlFinal }));
    } finally {
      setSubiendoImagen(false);
    }
  };

  return (
    <CatalogoConfigContext.Provider
      value={{
        productos,
        agregarProducto,
        actualizarProducto,
        eliminarProducto,
        vaciarProductos,
        recargarProductos,
        empleados,
        tablaEmpleadosDetectada,
        recargarEmpleados,
        agregarEmpleado,
        actualizarEmpleado,
        eliminarEmpleado,
        slidesHero,
        agregarSlideHero,
        actualizarSlideHero,
        eliminarSlideHero,
        imagenesSecciones,
        actualizarImagenSeccion,
        obtenerImagenSeccion,
        imagenesServicios,
        actualizarImagenServicio,
        subiendoImagen,
      }}
    >
      {children}
    </CatalogoConfigContext.Provider>
  );
};

export const useCatalogoConfig = () => {
  const ctx = useContext(CatalogoConfigContext);
  if (!ctx) {
    throw new Error(
      'useCatalogoConfig debe usarse dentro de CatalogoConfigProvider',
    );
  }
  return ctx;
};