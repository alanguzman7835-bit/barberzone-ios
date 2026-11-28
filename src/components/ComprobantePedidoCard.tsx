import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { useBzTheme } from '../constants/BzTheme';
import type { PedidoApartadoData } from './VistaAgendarCliente';

/* =====================================================================
   Utilidades y generador Code 128B real en SVG (sin librerías extra)
   ===================================================================== */

const mxn = (n: number) => `$${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

// Tabla oficial de patrones Code 128 (índices 0..106)
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

function generarBarrasCode128(texto: string): { modulos: number[]; totalUnidades: number } {
  const limpio = texto.trim() || 'PEDIDO';
  const START_B = 104;
  const STOP = 106;

  const codigos: number[] = [START_B];
  let checksum = START_B;

  for (let i = 0; i < limpio.length; i++) {
    const ascii = limpio.charCodeAt(i);
    const val = ascii >= 32 && ascii <= 126 ? ascii - 32 : 16; // fallback '0'
    codigos.push(val);
    checksum += val * (i + 1);
  }

  codigos.push(checksum % 103);
  codigos.push(STOP);

  const modulos: number[] = [];
  let totalUnidades = 0;

  for (const code of codigos) {
    const patron = CODE128_PATTERNS[code];
    for (let j = 0; j < patron.length; j++) {
      const ancho = Number(patron[j]);
      modulos.push(ancho);
      totalUnidades += ancho;
    }
  }

  return { modulos, totalUnidades };
}

const CodigoBarrasRealSvg: React.FC<{ valor: string; altura?: number }> = ({
  valor,
  altura = 54,
}) => {
  const { modulos, totalUnidades } = useMemo(() => generarBarrasCode128(valor), [valor]);
  const quietZone = 10;
  const viewWidth = totalUnidades + quietZone * 2;

  const barrasRects = useMemo(() => {
    const rects: { x: number; w: number }[] = [];
    let cursorX = quietZone;
    for (let i = 0; i < modulos.length; i++) {
      const w = modulos[i];
      if (i % 2 === 0) {
        rects.push({ x: cursorX, w });
      }
      cursorX += w;
    }
    return rects;
  }, [modulos]);

  return (
    <View style={styles.barcodeCardBlanca}>
      <Svg width="100%" height={altura} viewBox={`0 0 ${viewWidth} ${altura}`} preserveAspectRatio="none">
        <Rect x={0} y={0} width={viewWidth} height={altura} fill="#FFFFFF" />
        {barrasRects.map((b, idx) => (
          <Rect key={idx} x={b.x} y={0} width={b.w} height={altura} fill="#000000" />
        ))}
      </Svg>
      <Text style={styles.barcodeTextoFolio}>{valor}</Text>
    </View>
  );
};

/* =====================================================================
   Props
   ===================================================================== */

type Props = {
  pedido: PedidoApartadoData;
  clienteNombre?: string;
  onCerrar: () => void;
  textoBotonPrincipal?: string;
  textoBotonSecundario?: string;
  onSecundario?: () => void;
};

/* =====================================================================
   Componente: ComprobantePedidoCard (Ticket de compra / apartado)
   ===================================================================== */

export function ComprobantePedidoCard({
  pedido,
  clienteNombre = 'Cliente BarberZone',
  onCerrar,
  textoBotonPrincipal = 'Listo, cerrar ticket',
  textoBotonSecundario,
  onSecundario,
}: Props) {
  const { colors } = useBzTheme();
  const totalUnidades = useMemo(
    () => pedido.lineas.reduce((acc, item) => acc + item.cantidad, 0),
    [pedido.lineas],
  );

  return (
    <View style={[styles.ticketCard, { backgroundColor: colors.BzCard, borderColor: colors.BzBorder }]}>
      {/* Encabezado */}
      <View style={styles.topRow}>
        <View style={[styles.badgeOk, { backgroundColor: colors.BzText }]}>
          <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
            <Path
              d="M5 13l4 4L19 7"
              stroke={colors.BzBg}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
          <Text style={[styles.badgeTexto, { color: colors.BzBg }]}>PEDIDO APARTADO</Text>
        </View>
        <Text style={[styles.folioTexto, { color: colors.BzMuted }]}>#{pedido.folio}</Text>
      </View>

      <Text style={[styles.marcaTexto, { color: colors.BzMuted }]}>
        TICKET DE ENTREGA · BARBERZONE
      </Text>
      <Text style={[styles.sucursalTitulo, { color: colors.BzText }]}>{pedido.sucursal}</Text>

      {/* Línea punteada tipo ticket */}
      <View style={styles.dividerWrap}>
        <View style={[styles.muescaIzq, { backgroundColor: colors.BzBg }]} />
        <View style={[styles.lineaPunteada, { borderColor: colors.BzBorder }]} />
        <View style={[styles.muescaDer, { backgroundColor: colors.BzBg }]} />
      </View>

      {/* Datos generales */}
      <View style={styles.gridRow}>
        <View style={styles.datoBox}>
          <Text style={[styles.label, { color: colors.BzMuted }]}>CLIENTE</Text>
          <Text style={[styles.valor, { color: colors.BzText }]} numberOfLines={1}>
            {clienteNombre}
          </Text>
        </View>
        <View style={styles.datoBox}>
          <Text style={[styles.label, { color: colors.BzMuted }]}>FECHA DE COMPRA</Text>
          <Text style={[styles.valor, { color: colors.BzText }]}>{pedido.creadoEn}</Text>
        </View>
      </View>

      <View style={[styles.gridRow, { marginTop: 12 }]}>
        <View style={styles.datoBox}>
          <Text style={[styles.label, { color: colors.BzMuted }]}>ARTÍCULOS</Text>
          <Text style={[styles.valor, { color: colors.BzText }]}>
            {totalUnidades} {totalUnidades === 1 ? 'producto' : 'productos'}
          </Text>
        </View>
        <View style={styles.datoBox}>
          <Text style={[styles.label, { color: colors.BzMuted }]}>MÉTODO DE PAGO</Text>
          <Text style={[styles.valor, { color: colors.BzText }]}>En mostrador</Text>
        </View>
      </View>

      {/* Desglose de productos pedidos */}
      <View style={[styles.productosBox, { backgroundColor: colors.BzCardInner, borderColor: colors.BzBorder }]}>
        <Text style={[styles.label, { color: colors.BzMuted, marginBottom: 8 }]}>
          DETALLE DE PRODUCTOS
        </Text>

        <View style={{ gap: 8 }}>
          {pedido.lineas.map((linea) => (
            <View key={linea.id} style={styles.lineaProductoRow}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
                  {linea.nombre}
                </Text>
                <Text style={{ color: colors.BzMuted, fontSize: 11, marginTop: 1 }}>
                  {linea.cantidad} × {mxn(linea.precio)} c/u
                </Text>
              </View>
              <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                {mxn(linea.precio * linea.cantidad)}
              </Text>
            </View>
          ))}
        </View>

        <View style={[styles.totalLinea, { borderTopColor: colors.BzBorder }]}>
          <Text style={{ color: colors.BzMuted, fontSize: 12, fontWeight: '600' }}>TOTAL A PAGAR</Text>
          <Text style={{ color: colors.BzText, fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
            {mxn(pedido.total)}
          </Text>
        </View>
      </View>

      {/* Código de barras Code 128 real de verificación */}
      <View style={[styles.codigoBox, { backgroundColor: colors.BzBg, borderColor: colors.BzBorder }]}>
        <CodigoBarrasRealSvg valor={pedido.folio} altura={56} />
        <Text style={[styles.notaRecepcion, { color: colors.BzMuted }]}>
          Presenta este ticket en {pedido.sucursal} para recoger tus productos
        </Text>
      </View>

      {/* Botón principal */}
      <Pressable
        onPress={onCerrar}
        style={({ pressed }) => [
          styles.btnPrimario,
          { backgroundColor: colors.BzText, marginTop: 18, opacity: pressed ? 0.9 : 1 },
        ]}
      >
        <Text style={[styles.btnPrimarioTexto, { color: colors.BzBg }]}>{textoBotonPrincipal}</Text>
      </Pressable>

      {/* Botón secundario opcional */}
      {!!textoBotonSecundario && !!onSecundario && (
        <Pressable
          onPress={onSecundario}
          style={({ pressed }) => [
            styles.btnSecundario,
            { borderColor: colors.BzBorder, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.BzText, fontSize: 13, fontWeight: '600' }}>
            {textoBotonSecundario}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export default ComprobantePedidoCard;

/* =====================================================================
   Estilos
   ===================================================================== */

const styles = StyleSheet.create({
  ticketCard: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 22,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeOk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  badgeTexto: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  folioTexto: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  marcaTexto: {
    fontSize: 10,
    letterSpacing: 1.6,
    fontWeight: '500',
    marginTop: 16,
  },
  sucursalTitulo: {
    fontSize: 22,
    fontWeight: '600',
    marginTop: 4,
  },
  dividerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    marginHorizontal: -22,
  },
  muescaIzq: {
    width: 18,
    height: 18,
    borderRadius: 9,
    marginLeft: -9,
  },
  lineaPunteada: {
    flex: 1,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
  },
  muescaDer: {
    width: 18,
    height: 18,
    borderRadius: 9,
    marginRight: -9,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 12,
  },
  datoBox: {
    flex: 1,
  },
  label: {
    fontSize: 10,
    letterSpacing: 1.2,
    fontWeight: '600',
  },
  valor: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 3,
  },
  productosBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  lineaProductoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLinea: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  codigoBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  barcodeCardBlanca: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    alignItems: 'center',
  },
  barcodeTextoFolio: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 2.5,
    marginTop: 6,
    fontVariant: ['tabular-nums'],
  },
  notaRecepcion: {
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 15,
  },
  btnPrimario: {
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimarioTexto: {
    fontSize: 14,
    fontWeight: '600',
  },
  btnSecundario: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
});