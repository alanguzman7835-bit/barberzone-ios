import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BzTypography, useBzTheme } from '../constants/BzTheme';
import { UsuarioBz } from '../constants/Sesion';
import { BzAppearanceSheet } from './BzHeaderTema';
import {
  type CitaConfirmadaData,
  type PedidoApartadoData,
} from './VistaAgendarCliente';

type Props = {
  usuario: UsuarioBz;
  sucursalNombre: string;
  onCambiarSucursal: (nombre: string) => void;
  citasActivas: CitaConfirmadaData[];
  citaConfirmada: string | null;
  pedidosPendientes: PedidoApartadoData[];
  carritoCount: number;
  onIrAgendar: () => void;
  onIrTienda: () => void;
  onLogout: () => void;
};

type MovimientoItem = {
  id: string;
  tipo: 'cita' | 'compra';
  titulo: string;
  detalle: string;
  fecha: string;
  monto: string;
};

const HISTORIAL_MOVIMIENTOS_DEMO: MovimientoItem[] = [
  {
    id: 'mov-1',
    tipo: 'cita',
    titulo: 'Corte de cabello',
    detalle: 'Barbero: Carlos R. · Sucursal Olivete',
    fecha: 'Hace 3 semanas',
    monto: '$180',
  },
  {
    id: 'mov-2',
    tipo: 'compra',
    titulo: 'Cera Mate BarberZone',
    detalle: 'Compra en tienda · Sucursal Olivete',
    fecha: 'Hace 3 semanas',
    monto: '$220',
  },
  {
    id: 'mov-3',
    tipo: 'cita',
    titulo: 'Corte + barba',
    detalle: 'Barbero: Diego M. · Sucursal Olivete',
    fecha: 'Hace 6 semanas',
    monto: '$280',
  },
];

export const VistaPerfilCliente: React.FC<Props> = ({
  usuario,
  sucursalNombre,
  citasActivas,
  pedidosPendientes,
  onIrAgendar,
  onLogout,
}) => {
  const { colors } = useBzTheme();
  const insets = useSafeAreaInsets();
  const [mostrarTema, setMostrarTema] = useState(false);

  // Combina movimientos recientes activos (si los hay) con el historial
  const movimientosRecientes: MovimientoItem[] = [
    ...citasActivas.map((cita, idx) => {
      const c = cita as Record<string, any>;
      const nombreServicio =
        typeof c.servicio === 'string'
          ? c.servicio
          : c.servicio?.titulo ?? c.servicio?.nombre ?? 'Servicio';
      const nombreBarbero =
        typeof c.barbero === 'string' ? c.barbero : c.barbero?.nombre ?? 'Asignado';
      const cuando =
        c.fechaHora ??
        [c.fechaTexto ?? c.fechaISO, c.horaTexto ?? (c.hora24 != null ? `${c.hora24}:00` : '')]
          .filter(Boolean)
          .join(' · ');

      return {
        id: `cita-${cita.folio ?? idx}`,
        tipo: 'cita' as const,
        titulo: nombreServicio,
        detalle: `Barbero: ${nombreBarbero} · Folio ${cita.folio}`,
        fecha: cuando || 'Próxima cita',
        monto: c.servicio?.precio ? `$${c.servicio.precio}` : 'Agendada',
      };
    }),
    ...pedidosPendientes.map((ped) => ({
      id: `ped-${ped.folio}`,
      tipo: 'compra' as const,
      titulo: `Pedido apartado (${ped.lineas.length} art.)`,
      detalle: `Recoger en ${ped.sucursal} · Folio ${ped.folio}`,
      fecha: ped.creadoEn || 'Pendiente',
      monto: `$${ped.total}`,
    })),
    ...HISTORIAL_MOVIMIENTOS_DEMO,
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.BzBg }}>
      <BzAppearanceSheet visible={mostrarTema} onDismiss={() => setMostrarTema(false)} />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: 110,
          paddingHorizontal: 20,
          gap: 14,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Cabecera minimalista de Usuario */}
        <View style={[styles.card, { backgroundColor: colors.BzCard, borderColor: colors.BzBorder }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                backgroundColor: colors.BzCardInner,
                borderWidth: 1,
                borderColor: colors.BzText,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: colors.BzText, fontSize: 19, fontWeight: '500' }}>
                {usuario.iniciales}
              </Text>
            </View>

            <View style={{ flex: 1 }}>
              <Text style={[BzTypography.title, { color: colors.BzText, fontSize: 20 }]} numberOfLines={1}>
                {usuario.nombre}
              </Text>
              <Text style={{ color: colors.BzMuted, fontSize: 12, marginTop: 3 }}>
                {sucursalNombre}
              </Text>
            </View>
          </View>
        </View>

        {/* 2. Historial de Movimientos */}
        <View style={[styles.card, { backgroundColor: colors.BzCard, borderColor: colors.BzBorder }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={[BzTypography.label, { color: colors.BzMuted }]}>
              HISTORIAL DE MOVIMIENTOS
            </Text>
            <Pressable onPress={onIrAgendar} hitSlop={8}>
              <Text style={{ color: colors.BzText, fontSize: 12 }}>+ Nueva cita ›</Text>
            </Pressable>
          </View>

          {movimientosRecientes.map((mov, idx) => (
            <View key={mov.id}>
              {idx > 0 && (
                <View style={{ height: 1, backgroundColor: colors.BzBorder, marginVertical: 10 }} />
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: mov.tipo === 'cita' ? colors.BzText : colors.BzMuted,
                  }}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '500' }}>
                      {mov.titulo}
                    </Text>
                    <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
                      {mov.monto}
                    </Text>
                  </View>
                  <Text style={{ color: colors.BzMuted, fontSize: 11 }}>
                    {mov.detalle} · {mov.fecha}
                  </Text>
                </View>
              </View>
            </View>
          ))}
        </View>

        {/* 3. Apariencia (Blanco / Negro) y Cerrar Sesión */}
        <View style={{ gap: 10, marginTop: 2 }}>
          <Pressable
            onPress={() => setMostrarTema(true)}
            style={({ pressed }) => [
              styles.btnSecundario,
              {
                backgroundColor: colors.BzCard,
                borderColor: colors.BzBorder,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={{ color: colors.BzText, fontSize: 14, fontWeight: '500' }}>
              Apariencia (tema blanco / negro)
            </Text>
          </Pressable>

          <Pressable
            onPress={onLogout}
            style={({ pressed }) => [
              styles.btnSecundario,
              {
                borderColor: colors.BzDanger,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={{ color: colors.BzDanger, fontSize: 14, fontWeight: '500' }}>
              Cerrar sesión
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
};

export default VistaPerfilCliente;

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
  },
  btnSecundario: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});