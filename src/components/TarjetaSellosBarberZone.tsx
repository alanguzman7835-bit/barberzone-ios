import React, { useMemo } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useBzTheme } from '../constants/BzTheme';

type Props = {
  clienteId: string;
  clienteNombre: string;
  sellosAcumulados: number;
  sellosParaPremio?: number;
  premiosDisponibles?: number;
  imagenSelloActivo?: ImageSourcePropType;
  imagenFondoTira?: ImageSourcePropType;
  onPressCodigo?: () => void;
};

/* ---------- Ícono de sello por defecto (Navaja / Tijera minimalista) ---------- */
function IconoSelloBarber({ activo }: { activo: boolean }) {
  const stroke = activo ? '#FFFFFF' : '#7A7A7A';
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24" fill="none">
      <Circle cx={6.5} cy={6.5} r={3} stroke={stroke} strokeWidth={1.8} />
      <Circle cx={6.5} cy={17.5} r={3} stroke={stroke} strokeWidth={1.8} />
      <Path
        d="M20 4L8.6 15.4M14.5 14.5L20 20M8.6 8.6L12 12"
        stroke={stroke}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/* ---------- Generador visual estilo código PDF417 / Barras único por cliente ---------- */
function CodigoBarrasWallet({ valor }: { valor: string }) {
  const barras = useMemo(() => {
    let seed = 0;
    for (let i = 0; i < valor.length; i++) {
      seed = (seed * 31 + valor.charCodeAt(i)) % 997;
    }
    const lista: { x: number; w: number; h: number; y: number }[] = [];
    let cursorX = 8;

    // Barras guía izquierdas
    [4, 2, 1, 3].forEach((w) => {
      lista.push({ x: cursorX, w, h: 48, y: 6 });
      cursorX += w + 2;
    });

    // Matriz central tipo PDF417
    const cols = 26;
    const rows = 8;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        seed = (seed * 73 + c * 17 + r * 29) % 101;
        if (seed % 2 === 0) {
          lista.push({
            x: cursorX + c * 5,
            y: 6 + r * 6,
            w: seed % 4 === 0 ? 4 : 2.5,
            h: 5.2,
          });
        }
      }
    }
    cursorX += cols * 5 + 4;

    // Barras guía derechas
    [3, 1, 2, 4].forEach((w) => {
      lista.push({ x: cursorX, w, h: 48, y: 6 });
      cursorX += w + 2;
    });

    return { lista, totalWidth: cursorX + 6 };
  }, [valor]);

  return (
    <Svg width="100%" height={56} viewBox={`0 0 ${barras.totalWidth} 60`}>
      {barras.lista.map((b, i) => (
        <Rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill="#111111" />
      ))}
    </Svg>
  );
}

/* ---------- Componente Principal ---------- */
export function TarjetaSellosBarberZone({
  clienteId,
  clienteNombre,
  sellosAcumulados,
  sellosParaPremio = 5,
  premiosDisponibles = 0,
  imagenSelloActivo,
  imagenFondoTira,
  onPressCodigo,
}: Props) {
  const { colors } = useBzTheme();

  // Sellos dentro del ciclo actual (ej. 1 de 5)
  const sellosEnCiclo = sellosAcumulados % sellosParaPremio;

  return (
    <View
      style={[
        styles.passCard,
        {
          backgroundColor: colors.BzCard,
          borderColor: colors.BzBorder,
        },
      ]}
    >
      {/* Encabezado estilo Wallet */}
      <View style={styles.header}>
        <View>
          <Text style={[styles.marcaMini, { color: colors.BzMuted }]}>B|Z · MEMBRESÍA</Text>
          <Text style={[styles.tituloPass, { color: colors.BzText }]}>
            BarberZone Premia
          </Text>
        </View>
        <View style={[styles.badgeCiclo, { backgroundColor: colors.BzCardInner, borderColor: colors.BzBorder }]}>
          <Text style={{ color: colors.BzText, fontSize: 11, fontWeight: '600' }}>
            {sellosEnCiclo}/{sellosParaPremio}
          </Text>
        </View>
      </View>

      {/* Frase superior */}
      <Text style={[styles.fraseTop, { color: colors.BzMuted }]}>
        Tu mejor estilo...
      </Text>

      {/* Tira central con los círculos de sellos */}
      <View
        style={[
          styles.tiraSellos,
          {
            backgroundColor: colors.BzCardInner,
            borderColor: colors.BzBorder,
          },
        ]}
      >
        {imagenFondoTira && (
          <Image
            source={imagenFondoTira}
            style={[StyleSheet.absoluteFill, { opacity: 0.28 }]}
            resizeMode="cover"
          />
        )}

        <View style={styles.filaCirculos}>
          {Array.from({ length: sellosParaPremio }).map((_, idx) => {
            const desbloqueado = idx < sellosEnCiclo;
            return (
              <View
                key={idx}
                style={[
                  styles.selloCirculo,
                  {
                    backgroundColor: desbloqueado ? '#1A1A1A' : 'rgba(140, 140, 140, 0.16)',
                    borderColor: desbloqueado ? '#D4AF37' : colors.BzBorder,
                    borderWidth: desbloqueado ? 2.5 : 1.5,
                  },
                ]}
              >
                {imagenSelloActivo ? (
                  <Image
                    source={imagenSelloActivo}
                    style={[
                      styles.selloImagen,
                      !desbloqueado && { opacity: 0.32 },
                    ]}
                    resizeMode="cover"
                  />
                ) : (
                  <IconoSelloBarber activo={desbloqueado} />
                )}
              </View>
            );
          })}
        </View>
      </View>

      {/* Frase inferior alineada a la derecha */}
      <Text style={[styles.fraseBottom, { color: colors.BzMuted }]}>
        ...en cada visita.
      </Text>

      {/* Contadores: PREMIOS DISPONIBLES y SELLOS ACUMULADOS */}
      <View style={styles.metricasRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.metricaLabel, { color: colors.BzMuted }]}>
            PREMIOS DISPONIBLES
          </Text>
          <Text style={[styles.metricaValor, { color: colors.BzText }]}>
            {premiosDisponibles} {premiosDisponibles === 1 ? 'premio' : 'premios'}
          </Text>
        </View>

        <View style={{ flex: 1 }}>
          <Text style={[styles.metricaLabel, { color: colors.BzMuted }]}>
            SELLOS ACUMULADOS
          </Text>
          <Text style={[styles.metricaValor, { color: colors.BzText }]}>
            {sellosAcumulados} {sellosAcumulados === 1 ? 'sello' : 'sellos'}
          </Text>
        </View>
      </View>

      {/* Caja blanca inferior con código escaneable */}
      <Pressable
        onPress={onPressCodigo}
        style={({ pressed }) => [
          styles.barcodeBox,
          { opacity: pressed ? 0.92 : 1 },
        ]}
      >
        <CodigoBarrasWallet valor={`${clienteId}-${clienteNombre}`} />
        <Text style={styles.barcodeFooter}>
          {clienteNombre.toUpperCase()} · ID {clienteId}
        </Text>
      </Pressable>
    </View>
  );
}

export default TarjetaSellosBarberZone;

const styles = StyleSheet.create({
  passCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  marcaMini: {
    fontSize: 10,
    letterSpacing: 1.8,
    fontWeight: '600',
  },
  tituloPass: {
    fontSize: 22,
    fontWeight: '700',
    marginTop: 2,
  },
  badgeCiclo: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
  },
  fraseTop: {
    fontSize: 13,
    marginTop: 4,
  },
  tiraSellos: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    overflow: 'hidden',
  },
  filaCirculos: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selloCirculo: {
    flex: 1,
    aspectRatio: 1,
    maxWidth: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  selloImagen: {
    width: '100%',
    height: '100%',
  },
  fraseBottom: {
    fontSize: 13,
    textAlign: 'right',
    marginBottom: 6,
  },
  metricasRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
    marginBottom: 8,
  },
  metricaLabel: {
    fontSize: 10,
    letterSpacing: 1.1,
    fontWeight: '600',
  },
  metricaValor: {
    fontSize: 24,
    fontWeight: '400',
    marginTop: 2,
  },
  barcodeBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingTop: 10,
    paddingBottom: 8,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  barcodeFooter: {
    color: '#222222',
    fontSize: 11,
    fontWeight: '500',
    letterSpacing: 0.8,
    marginTop: 2,
  },
});