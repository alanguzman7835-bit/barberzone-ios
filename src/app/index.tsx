import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { CampoContrasenaAnimado, CasillasPin, EstadoPin } from '../components/Animaciones';
import { MainAppShell } from '../components/MenuPrincipal';
import TransicionVistaBz from '../components/TransicionVistaBz';
import { AgendaProvider } from '../constants/AgendaContext';
import { useBzTheme } from '../constants/BzTheme';
import {
  RepositorioUsuarios,
  RolSesion,
  UsuarioBz,
  sincronizarUsuariosDesdeSupabase,
} from '../constants/Sesion';
import { supabase } from '../constants/supabase';

type Screen = 'CARGANDO' | 'BIENVENIDA' | 'LOGIN' | 'CREAR_CUENTA' | 'PIN' | 'HOME';

const STORAGE_KEY_EQUIPO = 'bz_empleado_recordado_v1';

/* ---------- Persistencia local compatible con Web / Electron y Móvil ---------- */

const memoriaFallback: Record<string, string> = {};

async function guardarEmpleadoRecordado(usuario: UsuarioBz): Promise<void> {
  const json = JSON.stringify(usuario);
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_EQUIPO, json);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    if (AsyncStorage) {
      await AsyncStorage.setItem(STORAGE_KEY_EQUIPO, json);
      return;
    }
  } catch {
    // Fallback en memoria si no está disponible storage
  }
  memoriaFallback[STORAGE_KEY_EQUIPO] = json;
}

async function leerEmpleadoRecordado(): Promise<UsuarioBz | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      raw = window.localStorage.getItem(STORAGE_KEY_EQUIPO);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      if (AsyncStorage) {
        raw = await AsyncStorage.getItem(STORAGE_KEY_EQUIPO);
      }
    }
    if (!raw) raw = memoriaFallback[STORAGE_KEY_EQUIPO] ?? null;
    if (!raw) return null;
    return JSON.parse(raw) as UsuarioBz;
  } catch {
    return null;
  }
}

async function borrarEmpleadoRecordado(): Promise<void> {
  delete memoriaFallback[STORAGE_KEY_EQUIPO];
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY_EQUIPO);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    if (AsyncStorage) {
      await AsyncStorage.removeItem(STORAGE_KEY_EQUIPO);
    }
  } catch {
    // Ignorar error
  }
}

function esCuentaDeEquipo(u: UsuarioBz): boolean {
  return u.rol !== RolSesion.CLIENTE;
}

/* ---------- Iconos Vectoriales Finos ---------- */

const PersonIcon: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={7.2} r={4.8} stroke={color} strokeWidth={1.5} strokeLinecap="round" />
    <Path d="M3.6 22C3.6 13.2 20.4 13.2 20.4 22" stroke={color} strokeWidth={1.5} strokeLinecap="round" />
  </Svg>
);

const LockIcon: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Rect x={4.3} y={10.8} width={15.4} height={10.8} rx={3} stroke={color} strokeWidth={1.5} />
    <Path d="M7.7 10.8V7.7C7.7 0.5 16.3 0.5 16.3 7.7V10.8" stroke={color} strokeWidth={1.5} strokeLinecap="round" />
  </Svg>
);

const PinIcon: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
    <Path d="M12 22.8C1.2 13.2 2.4 1.4 12 1.4C21.6 1.4 22.8 13.2 12 22.8Z" stroke={color} strokeWidth={1.4} />
    <Circle cx={12} cy={9.6} r={3.3} stroke={color} strokeWidth={1.4} />
  </Svg>
);

const KeypadIcon: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
    {[0, 1, 2].map((r) =>
      [0, 1, 2].map((c) => <Circle key={`${r}-${c}`} cx={4 + c * 8} cy={4 + r * 8} r={1.8} fill={color} />)
    )}
  </Svg>
);

/* ---------- Componentes Base ---------- */

const LabelWithLines: React.FC<{ text: string }> = ({ text }) => {
  const { colors } = useBzTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.BzMuted, opacity: 0.5 }} />
      <Text style={{ color: colors.BzMuted, fontSize: 10, letterSpacing: 3, marginHorizontal: 12 }}>{text}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.BzMuted, opacity: 0.5 }} />
    </View>
  );
};

const Monogram: React.FC = () => {
  const { colors } = useBzTheme();
  return (
    <View style={{ width: '100%', alignItems: 'center', gap: 14 }}>
      <LabelWithLines text="BARBER ZONE" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Text style={{ color: colors.BzText, fontSize: 60, fontWeight: '200' }}>B</Text>
        <View style={{ width: 1, height: 56, backgroundColor: colors.BzText }} />
        <Text style={{ color: colors.BzText, fontSize: 60, fontWeight: '200' }}>Z</Text>
      </View>
      <LabelWithLines text="CUT, SHAVE & FADE" />
    </View>
  );
};

const PrimaryButton: React.FC<{ text: string; onPress: () => void; disabled?: boolean }> = ({
  text,
  onPress,
  disabled,
}) => {
  const { colors } = useBzTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={[styles.primaryBtn, { backgroundColor: colors.BzText, opacity: disabled ? 0.6 : 1 }]}
    >
      <Text style={{ color: colors.BzBg, fontWeight: '500', fontSize: 15 }}>{text}</Text>
    </Pressable>
  );
};

const SecondaryButton: React.FC<{ text: string; onPress: () => void; icon?: React.ReactNode }> = ({
  text,
  onPress,
  icon,
}) => {
  const { colors } = useBzTheme();
  return (
    <Pressable onPress={onPress} style={[styles.secondaryBtn, { borderColor: colors.BzBorder }]}>
      {icon && <View style={{ marginRight: 8 }}>{icon}</View>}
      <Text style={{ color: colors.BzText, fontWeight: icon ? '600' : '400', fontSize: 15 }}>{text}</Text>
    </Pressable>
  );
};

const BzField: React.FC<{
  value: string;
  onChange: (t: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'phone-pad';
  leading?: React.ReactNode;
}> = ({ value, onChange, placeholder, keyboardType = 'default', leading }) => {
  const { colors } = useBzTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        styles.fieldBox,
        {
          backgroundColor: colors.BzBg,
          borderColor: focused ? colors.BzText : colors.BzBorder,
        },
      ]}
    >
      {leading && <View style={{ marginRight: 10 }}>{leading}</View>}
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.BzMuted}
        keyboardType={keyboardType}
        autoCapitalize="none"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ flex: 1, color: colors.BzText, fontSize: 14, height: '100%' }}
      />
    </View>
  );
};

/* ---------- Pantallas ---------- */

const BienvenidaScreen: React.FC<{
  empleadoRecordado: UsuarioBz | null;
  onLogin: () => void;
  onCrear: () => void;
  onIrAPin: () => void;
}> = ({ empleadoRecordado, onLogin, onCrear, onIrAPin }) => {
  const { colors } = useBzTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingVertical: 24 }}>
      <View style={{ flex: 1, justifyContent: 'center', width: '100%', alignItems: 'center' }}>
        <Monogram />
        <View style={{ height: 48 }} />
        <View style={{ paddingHorizontal: 24, maxWidth: 420, width: '100%', gap: 12 }}>
          <Text style={{ color: colors.BzText, fontSize: 22, fontWeight: '300' }}>Bienvenido</Text>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>
            Entra a tu cuenta o crea una para agendar tu cita.
          </Text>
          <View style={{ height: 4 }} />
          <PrimaryButton text="Iniciar sesión" onPress={onLogin} />
          <SecondaryButton text="Crear cuenta" onPress={onCrear} />

          {empleadoRecordado && (
            <SecondaryButton
              text={`Entrar con PIN (${empleadoRecordado.nombre})`}
              onPress={onIrAPin}
              icon={<KeypadIcon color={colors.BzText} />}
            />
          )}
        </View>
      </View>
      <Text style={{ color: colors.BzMuted, fontSize: 11, textAlign: 'center', paddingHorizontal: 24 }}>
        ¿Eres parte del equipo? Tu cuenta la crea el Dueño o el Encargado.
      </Text>
    </View>
  );
};

const LoginScreen: React.FC<{
  empleadoRecordado: UsuarioBz | null;
  onBack: () => void;
  onEnter: (u: UsuarioBz) => void;
  onPin: () => void;
}> = ({ empleadoRecordado, onBack, onEnter, onPin }) => {
  const { colors } = useBzTheme();
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const handleLogin = async () => {
    const identificador = user.trim();
    if (!identificador || !password) {
      setError('Ingresa tu nombre/teléfono y contraseña');
      return;
    }
    setCargando(true);
    setError(null);
    try {
      // 1. Intento estándar por usuario/teléfono
      let u = await RepositorioUsuarios.iniciarSesionAsync(identificador, password);

      // 2. Si no entró (ej. escribió su nombre "Moy"), buscar en Supabase por nombre o teléfono
      if (!u) {
        const soloNumeros = identificador.replace(/\D/g, '');
        const { data } = await supabase
          .from('usuarios')
          .select('*')
          .eq('contrasena', password);

        const encontrado = (data ?? []).find((row: any) => {
          if (row.activo === false) return false;
          const nom = String(row.nombre ?? '').trim().toLowerCase();
          const usr = String(row.usuario ?? '').trim().toLowerCase();
          const q = identificador.toLowerCase();
          return nom === q || usr === q || (soloNumeros.length >= 7 && usr === soloNumeros);
        });

        if (encontrado) {
          u = {
            id: encontrado.id,
            usuario: encontrado.usuario,
            nombre: encontrado.nombre,
            iniciales: encontrado.iniciales || 'BZ',
            contrasena: encontrado.contrasena,
            pin: encontrado.pin || '',
            rol: encontrado.rol as RolSesion,
            sucursal: encontrado.sucursal || 'Olivete',
            activo: encontrado.activo !== false,
            comisionServicios: encontrado.comision_servicios ?? '',
            comisionProductos: encontrado.comision_productos ?? '',
          };
          await sincronizarUsuariosDesdeSupabase().catch(() => {});
        }
      }

      if (u) onEnter(u);
      else setError('Usuario o contraseña incorrectos');
    } finally {
      setCargando(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ alignItems: 'center', paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={onBack} style={{ alignSelf: 'flex-start', paddingLeft: 24, paddingTop: 12 }}>
        <Text style={{ color: colors.BzMuted, fontSize: 14 }}>‹ Volver</Text>
      </Pressable>
      <View style={{ height: 20 }} />
      <Monogram />
      <View style={{ height: 24 }} />

      <View
        style={[
          styles.card,
          { backgroundColor: colors.BzCard, borderColor: colors.BzBorder, marginHorizontal: 24, maxWidth: 420, width: '90%' },
        ]}
      >
        <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '600' }}>Iniciar sesión</Text>
        <BzField
          value={user}
          onChange={(t) => {
            setUser(t);
            setError(null);
          }}
          placeholder="Nombre o teléfono"
          leading={<PersonIcon color={colors.BzMuted} />}
        />
        <CampoContrasenaAnimado
          value={password}
          onChange={(t) => {
            setPassword(t);
            setError(null);
          }}
          placeholder="Contraseña"
          leading={<LockIcon color={colors.BzMuted} />}
        />
        {error && <Text style={{ color: colors.BzDanger, fontSize: 12 }}>{error}</Text>}
        <Text style={{ color: colors.BzMuted, fontSize: 11, alignSelf: 'flex-end' }}>¿Olvidaste tu contraseña?</Text>

        <PrimaryButton text={cargando ? 'Verificando...' : 'Entrar'} onPress={handleLogin} disabled={cargando} />

        {empleadoRecordado && (
          <>
            <Text style={{ color: colors.BzMuted, fontSize: 11, textAlign: 'center' }}>o</Text>
            <SecondaryButton
              text={`Entrar con PIN (${empleadoRecordado.nombre})`}
              onPress={onPin}
              icon={<KeypadIcon color={colors.BzText} />}
            />
          </>
        )}
      </View>

      <View style={{ height: 18 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <PinIcon color={colors.BzMuted} />
        <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Sucursal: Olivete  ⌄</Text>
      </View>
    </ScrollView>
  );
};

const CrearCuentaScreen: React.FC<{ onBack: () => void; onCreada: (u: UsuarioBz) => void }> = ({ onBack, onCreada }) => {
  const { colors } = useBzTheme();
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const handleCrearCuenta = async () => {
    if (!nombre.trim()) return setError('Escribe tu nombre completo');
    if (telefono.length !== 10) return setError('El teléfono debe tener 10 dígitos');
    if (contrasena.length < 8) return setError('La contraseña debe tener al menos 8 caracteres');

    setGuardando(true);
    setError(null);

    try {
      const iniciales = nombre
        .trim()
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join('');

      const nuevoUsuario: UsuarioBz = {
        id: `c-${telefono}`,
        usuario: telefono,
        nombre: nombre.trim(),
        iniciales: iniciales || 'CL',
        contrasena,
        pin: '',
        rol: RolSesion.CLIENTE,
        sucursal: 'Olivete',
        activo: true,
        comisionServicios: '',
        comisionProductos: '',
      };

      const { error: errDB } = await supabase.from('usuarios').insert({
        id: nuevoUsuario.id,
        usuario: nuevoUsuario.usuario,
        nombre: nuevoUsuario.nombre,
        iniciales: nuevoUsuario.iniciales,
        contrasena: nuevoUsuario.contrasena,
        pin: '',
        rol: nuevoUsuario.rol,
        sucursal: nuevoUsuario.sucursal,
        activo: true,
        comision_servicios: '',
        comision_productos: '',
      });

      if (errDB) {
        if (errDB.code === '23505') {
          setError('Ya existe una cuenta registrada con ese teléfono');
        } else {
          setError(`No se pudo guardar en Supabase: ${errDB.message}`);
        }
        return;
      }

      await sincronizarUsuariosDesdeSupabase();
      onCreada(nuevoUsuario);
    } catch (e: any) {
      setError(e?.message || 'Error de conexión al crear la cuenta');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ alignItems: 'center', paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={onBack} style={{ alignSelf: 'flex-start', paddingLeft: 24, paddingTop: 12 }}>
        <Text style={{ color: colors.BzMuted, fontSize: 14 }}>‹ Volver</Text>
      </Pressable>
      <View style={{ height: 16 }} />
      <Text style={{ color: colors.BzText, fontSize: 28, fontWeight: '300' }}>B|Z</Text>
      <View style={{ height: 16 }} />

      <View
        style={[
          styles.card,
          { backgroundColor: colors.BzCard, borderColor: colors.BzBorder, marginHorizontal: 24, maxWidth: 420, width: '90%' },
        ]}
      >
        <Text style={{ color: colors.BzText, fontSize: 16, fontWeight: '600' }}>Crear cuenta</Text>
        <Text style={{ color: colors.BzMuted, fontSize: 12 }}>
          Con tu cuenta podrás agendar y consultar tus citas.
        </Text>

        <BzField
          value={nombre}
          onChange={(t) => {
            setNombre(t);
            setError(null);
          }}
          placeholder="Nombre completo"
          leading={<PersonIcon color={colors.BzMuted} />}
        />
        <BzField
          value={telefono}
          onChange={(t) => {
            setTelefono(t.replace(/\D/g, '').slice(0, 10));
            setError(null);
          }}
          placeholder="Teléfono (10 dígitos)"
          keyboardType="phone-pad"
          leading={<KeypadIcon color={colors.BzMuted} />}
        />
        <CampoContrasenaAnimado
          value={contrasena}
          onChange={(t) => {
            setContrasena(t);
            setError(null);
          }}
          placeholder="Contraseña (mínimo 8 caracteres)"
          mostrarFortaleza
          leading={<LockIcon color={colors.BzMuted} />}
        />

        {error && <Text style={{ color: colors.BzDanger, fontSize: 12 }}>{error}</Text>}
        <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
          Al crear tu cuenta aceptas el aviso de privacidad de BarberZone.
        </Text>

        <PrimaryButton
          text={guardando ? 'Creando cuenta...' : 'Crear cuenta'}
          onPress={handleCrearCuenta}
          disabled={guardando}
        />
      </View>
    </ScrollView>
  );
};

/* ---------- Pantalla de PIN directo desde teclado (sin botones en pantalla) ---------- */

const PinScreen: React.FC<{
  usuario: UsuarioBz;
  onSuccess: (u: UsuarioBz) => void;
  onUsarOtraCuenta: () => void;
  onOlvidarEquipo: () => void;
}> = ({ usuario, onSuccess, onUsarOtraCuenta, onOlvidarEquipo }) => {
  const { colors } = useBzTheme();
  const [pin, setPin] = useState('');
  const [estado, setEstado] = useState<EstadoPin>(EstadoPin.NORMAL);
  const inputRef = useRef<any>(null);

  const pinCorrecto = usuario.pin || '0000';

  const enfocarInput = () => {
    setTimeout(() => {
      inputRef.current?.focus?.();
    }, 60);
  };

  useEffect(() => {
    setPin('');
    setEstado(EstadoPin.NORMAL);
    enfocarInput();
  }, [usuario]);

  useEffect(() => {
    if (estado === EstadoPin.EXITO) {
      const t = setTimeout(() => onSuccess(usuario), 650);
      return () => clearTimeout(t);
    }
    if (estado === EstadoPin.ERROR) {
      const t = setTimeout(() => {
        setPin('');
        setEstado(EstadoPin.NORMAL);
        enfocarInput();
      }, 650);
      return () => clearTimeout(t);
    }
  }, [estado, usuario, onSuccess]);

  const manejarCambioPin = (texto: string) => {
    if (estado !== EstadoPin.NORMAL) return;
    const limpio = texto.replace(/\D/g, '').slice(0, 4);
    setPin(limpio);

    if (limpio.length === 4) {
      setEstado(limpio === pinCorrecto ? EstadoPin.EXITO : EstadoPin.ERROR);
    }
  };

  return (
    <Pressable
      onPress={enfocarInput}
      style={{
        flex: 1,
        padding: 24,
        alignItems: 'center',
        justifyContent: 'center',
        maxWidth: 460,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <Text style={{ color: colors.BzText, fontSize: 32, fontWeight: '300' }}>B|Z</Text>
      <Text style={{ color: colors.BzMuted, fontSize: 13, marginTop: 4 }}>Sucursal: {usuario.sucursal}</Text>

      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          borderWidth: 1,
          borderColor: colors.BzMuted,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 24,
        }}
      >
        <Text style={{ color: colors.BzText, fontSize: 20 }}>{usuario.iniciales}</Text>
      </View>

      <Text style={{ color: colors.BzText, fontSize: 22, fontWeight: '300', marginTop: 10 }}>{usuario.nombre}</Text>
      <Text style={{ color: colors.BzMuted, fontSize: 12 }}>{usuario.rol}</Text>

      <Text style={{ color: colors.BzText, fontSize: 14, marginTop: 22, marginBottom: 14 }}>
        Teclea tu PIN de 4 dígitos
      </Text>

      <View style={{ position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
        <CasillasPin pin={pin} estado={estado} />
        <TextInput
          ref={inputRef}
          value={pin}
          onChangeText={manejarCambioPin}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          maxLength={4}
          autoFocus
          caretHidden
          secureTextEntry
          accessibilityLabel="Ingresa tu PIN de 4 dígitos"
          style={styles.hiddenPinInput}
        />
      </View>

      <Text style={{ color: colors.BzDanger, fontSize: 12, marginTop: 10, minHeight: 18 }}>
        {estado === EstadoPin.ERROR ? 'PIN incorrecto, intenta de nuevo' : ' '}
      </Text>

      <View style={{ flexDirection: 'row', gap: 18, marginTop: 28 }}>
        <Pressable onPress={onUsarOtraCuenta} style={{ padding: 8 }}>
          <Text style={{ color: colors.BzText, fontWeight: '500', fontSize: 13 }}>
            Entrar con usuario y contraseña
          </Text>
        </Pressable>
        <Pressable onPress={onOlvidarEquipo} style={{ padding: 8 }}>
          <Text style={{ color: colors.BzMuted, fontSize: 13 }}>Cambiar cuenta</Text>
        </Pressable>
      </View>
    </Pressable>
  );
};

/* ---------- Límite de errores ---------- */

const PantallaError: React.FC<{ mensaje: string; onReset: () => void }> = ({ mensaje, onReset }) => {
  const { colors } = useBzTheme();
  return (
    <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 12 }}>
      <Text style={{ color: colors.BzDanger, fontSize: 16, fontWeight: '600' }}>
        Ocurrió un error al abrir esta pantalla
      </Text>
      <Text selectable style={{ color: colors.BzText, fontSize: 12 }}>
        {mensaje}
      </Text>
      <Pressable onPress={onReset} style={[styles.primaryBtn, { backgroundColor: colors.BzText }]}>
        <Text style={{ color: colors.BzBg, fontWeight: '500', fontSize: 15 }}>Volver al inicio</Text>
      </Pressable>
    </View>
  );
};

class LimiteErrores extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <PantallaError
          mensaje={String(this.state.error.message)}
          onReset={() => {
            this.setState({ error: null });
            this.props.onReset();
          }}
        />
      );
    }
    return this.props.children;
  }
}

/* ---------- Contenedor Principal ---------- */

function AppRouter() {
  const { colors } = useBzTheme();
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>('CARGANDO');
  const [usuarioActual, setUsuarioActual] = useState<UsuarioBz | null>(null);
  const [empleadoRecordado, setEmpleadoRecordado] = useState<UsuarioBz | null>(null);

  useEffect(() => {
    let montado = true;

    async function inicializarSesion() {
      const [recordado, listaActualizada] = await Promise.all([
        leerEmpleadoRecordado(),
        sincronizarUsuariosDesdeSupabase().catch(() => [] as UsuarioBz[]),
      ]);

      if (!montado) return;

      if (recordado && esCuentaDeEquipo(recordado)) {
        const actualizado =
          listaActualizada.find((u) => u.id === recordado.id || u.usuario === recordado.usuario) || recordado;

        if (actualizado.activo !== false) {
          setEmpleadoRecordado(actualizado);
          await guardarEmpleadoRecordado(actualizado);
          setScreen('LOGIN');
          return;
        }
      }

      setScreen('BIENVENIDA');
    }

    void inicializarSesion();
    return () => {
      montado = false;
    };
  }, []);

  const handleAutenticado = async (u: UsuarioBz) => {
    setUsuarioActual(u);

    if (esCuentaDeEquipo(u)) {
      setEmpleadoRecordado(u);
      await guardarEmpleadoRecordado(u);
    }

    setScreen('HOME');
  };

  const handleLogout = () => {
    setUsuarioActual(null);
    if (empleadoRecordado && esCuentaDeEquipo(empleadoRecordado)) {
      setScreen('LOGIN');
    } else {
      setScreen('BIENVENIDA');
    }
  };

  const handleOlvidarEquipo = async () => {
    await borrarEmpleadoRecordado();
    setEmpleadoRecordado(null);
    setUsuarioActual(null);
    setScreen('LOGIN');
  };

  if (screen === 'CARGANDO') {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.BzBg,
          alignItems: 'center',
          justifyContent: 'center',
          paddingTop: insets.top,
        }}
      >
        <Text style={{ color: colors.BzText, fontSize: 32, fontWeight: '200', letterSpacing: 4 }}>B|Z</Text>
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.BzBg,
        paddingTop: insets.top,
      }}
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <TransicionVistaBz vistaKey={screen}>
          {screen === 'BIENVENIDA' && (
            <BienvenidaScreen
              empleadoRecordado={empleadoRecordado}
              onLogin={() => setScreen('LOGIN')}
              onCrear={() => setScreen('CREAR_CUENTA')}
              onIrAPin={() => setScreen('PIN')}
            />
          )}
          {screen === 'LOGIN' && (
            <LoginScreen
              empleadoRecordado={empleadoRecordado}
              onBack={() => setScreen('BIENVENIDA')}
              onEnter={handleAutenticado}
              onPin={() => {
                if (empleadoRecordado) setScreen('PIN');
              }}
            />
          )}
          {screen === 'CREAR_CUENTA' && (
            <CrearCuentaScreen
              onBack={() => setScreen('BIENVENIDA')}
              onCreada={handleAutenticado}
            />
          )}
          {screen === 'PIN' && empleadoRecordado && (
            <PinScreen
              usuario={empleadoRecordado}
              onSuccess={handleAutenticado}
              onUsarOtraCuenta={() => setScreen('LOGIN')}
              onOlvidarEquipo={handleOlvidarEquipo}
            />
          )}
          {screen === 'HOME' && usuarioActual && (
            <LimiteErrores onReset={handleLogout}>
              <MainAppShell usuario={usuarioActual} onLogout={handleLogout} />
            </LimiteErrores>
          )}
        </TransicionVistaBz>
      </KeyboardAvoidingView>
    </View>
  );
}

export default function Index() {
  return (
    <AgendaProvider>
      <AppRouter />
    </AgendaProvider>
  );
}

const styles = StyleSheet.create({
  primaryBtn: {
    width: '100%',
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtn: {
    width: '100%',
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  card: {
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  hiddenPinInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: 'transparent',
    backgroundColor: 'transparent',
  },
});