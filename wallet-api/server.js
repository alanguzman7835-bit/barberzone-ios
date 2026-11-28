require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const serviceAccount = require('./service-account.json');

const app = express();
app.use(cors());
app.use(express.json());

const ISSUER_ID = process.env.GOOGLE_ISSUER_ID;
const CLASS_ID = `${ISSUER_ID}.barberzone_lealtad_v1`;

app.post('/api/wallet/google', (req, res) => {
  try {
    const { clienteId = 'cli-01', nombre = 'Cliente BarberZone', sellos = 0, folio } = req.body;
    const objectId = `${ISSUER_ID}.${clienteId.replace(/[^a-zA-Z0-9_.-]/g, '_')}_${Date.now()}`;

    const payload = {
      iss: serviceAccount.client_email,
      aud: 'google',
      origins: ['http://localhost:8081', 'https://barberzone.app'],
      typ: 'savetowallet',
      payload: {
        loyaltyClasses: [
          {
            id: CLASS_ID,
            issuerName: 'BarberZone',
            programName: 'Tarjeta de Lealtad BarberZone',
            programLogo: {
              sourceUri: {
                uri: 'https://storage.googleapis.com/wallet-lab-tools-codelab-artifacts-public/pass_overview_logo.png',
              },
            },
            hexBackgroundColor: '#141416',
            reviewStatus: 'UNDER_REVIEW',
          },
        ],
        loyaltyObjects: [
          {
            id: objectId,
            classId: CLASS_ID,
            state: 'ACTIVE',
            accountId: folio || clienteId,
            accountName: nombre,
            loyaltyPoints: {
              label: 'Sellos',
              balance: { int: Number(sellos) },
            },
            barcode: {
              type: 'QR_CODE',
              value: folio || clienteId,
              alternateText: folio || clienteId,
            },
          },
        ],
      },
    };

    const token = jwt.sign(payload, serviceAccount.private_key, { algorithm: 'RS256' });
    const url = `https://pay.google.com/gp/v/save/${token}`;

    res.json({ ok: true, url });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.listen(3001, '0.0.0.0', () => {
  console.log('Google Wallet API corriendo en http://localhost:3001');
});