import React, { createContext, useContext, useState } from 'react';

export type CuentaSellos = {
  clienteId: string;
  nombre: string;
  telefono: string;
  sellosAcumulados: number;
  premiosDisponibles: number;
  historialSellos: {
    id: string;
    fecha: string;
    metodoPago: 'efectivo' | 'tarjeta' | 'transferencia';
    sucursal: string;
  }[];
};

type SellosContextType = {
  cuentas: CuentaSellos[];
  sellosParaPremio: number;
  obtenerCuentaCliente: (clienteId: string, nombreFallback?: string) => CuentaSellos;
  registrarSelloPorPago: (params: {
    clienteId: string;
    nombreCliente?: string;
    metodoPago: 'efectivo' | 'tarjeta' | 'transferencia';
    sucursal: string;
  }) => { cuentaActualizada: CuentaSellos; ganoPremioNuevo: boolean };
  canjearPremio: (clienteId: string) => boolean;
};

const SELLOS_PARA_PREMIO = 5;

const CUENTAS_INICIALES: CuentaSellos[] = [
  {
    clienteId: 'BZ-1042',
    nombre: 'Juan Pérez',
    telefono: '3312345678',
    sellosAcumulados: 1,
    premiosDisponibles: 0,
    historialSellos: [],
  },
];

const SellosContext = createContext<SellosContextType | null>(null);

export const SellosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cuentas, setCuentas] = useState<CuentaSellos[]>(CUENTAS_INICIALES);

  const obtenerCuentaCliente = (clienteId: string, nombreFallback = 'Cliente BarberZone'): CuentaSellos => {
    const existente = cuentas.find((c) => c.clienteId === clienteId);
    if (existente) return existente;
    return {
      clienteId,
      nombre: nombreFallback,
      telefono: '',
      sellosAcumulados: 0,
      premiosDisponibles: 0,
      historialSellos: [],
    };
  };

  const registrarSelloPorPago: SellosContextType['registrarSelloPorPago'] = ({
    clienteId,
    nombreCliente = 'Cliente BarberZone',
    metodoPago,
    sucursal,
  }) => {
    let cuentaResultado!: CuentaSellos;
    let ganoPremioNuevo = false;

    setCuentas((prev) => {
      const idx = prev.findIndex((c) => c.clienteId === clienteId);
      const base: CuentaSellos =
        idx >= 0
          ? prev[idx]
          : {
              clienteId,
              nombre: nombreCliente,
              telefono: '',
              sellosAcumulados: 0,
              premiosDisponibles: 0,
              historialSellos: [],
            };

      const nuevosSellos = base.sellosAcumulados + 1;
      const completoCiclo = nuevosSellos % SELLOS_PARA_PREMIO === 0;
      ganoPremioNuevo = completoCiclo;

      cuentaResultado = {
        ...base,
        sellosAcumulados: nuevosSellos,
        premiosDisponibles: completoCiclo
          ? base.premiosDisponibles + 1
          : base.premiosDisponibles,
        historialSellos: [
          {
            id: `sello-${Date.now()}`,
            fecha: new Date().toLocaleDateString('es-MX'),
            metodoPago,
            sucursal,
          },
          ...base.historialSellos,
        ],
      };

      if (idx >= 0) {
        const copia = [...prev];
        copia[idx] = cuentaResultado;
        return copia;
      }
      return [cuentaResultado, ...prev];
    });

    return { cuentaActualizada: cuentaResultado, ganoPremioNuevo };
  };

  const canjearPremio = (clienteId: string): boolean => {
    let canjeado = false;
    setCuentas((prev) =>
      prev.map((c) => {
        if (c.clienteId === clienteId && c.premiosDisponibles > 0) {
          canjeado = true;
          return { ...c, premiosDisponibles: c.premiosDisponibles - 1 };
        }
        return c;
      }),
    );
    return canjeado;
  };

  return (
    <SellosContext.Provider
      value={{
        cuentas,
        sellosParaPremio: SELLOS_PARA_PREMIO,
        obtenerCuentaCliente,
        registrarSelloPorPago,
        canjearPremio,
      }}
    >
      {children}
    </SellosContext.Provider>
  );
};

export function useSellos() {
  const ctx = useContext(SellosContext);
  if (!ctx) throw new Error('useSellos debe usarse dentro de SellosProvider');
  return ctx;
}