import assert from 'node:assert/strict';
import type { PropertyQrMetadata } from '../src/features/properties/propertyApi';
import { propertyQrImageUrl } from '../src/features/properties/propertyQrSharing';

const metadata = {
  propertyId: 'property-id',
  propertyCode: 'PG-001',
  propertyName: 'PG',
  status: 'READY',
  imageUrl: 'https://images.example/qr.png',
  onboardingUrl: 'https://pgbuddy.vkishnu141.workers.dev/#/join-pg/0123456789abcdef0123456789abcdef',
  generatedAt: '2026-12-28T10:00:00.000Z',
  onboardingEligible: true,
} satisfies PropertyQrMetadata;

const url = new URL(propertyQrImageUrl(metadata));
assert.equal(url.origin, 'https://images.example');
assert.equal(url.pathname, '/qr.png');
assert.equal(url.searchParams.get('v'), metadata.generatedAt);
assert.equal(propertyQrImageUrl({ ...metadata, generatedAt: null }), metadata.imageUrl);
console.log('Permanent QR image cache-busting URL tests passed.');
