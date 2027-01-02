import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { getPrivatePhotoUrls, listOwnerPropertySummaries } from './propertyApi';
import type { PropertyRecord } from './propertyApi';
import { PropertyInventoryPanel } from './PropertyInventoryPanel';
import { Skeleton, SkeletonCard } from '../../components/ui/AnimationAndSkeleton';
import { AnimatedSection } from '../../components/ui/AnimationAndSkeleton';
import './OwnerManageBedsPage.css';

export function OwnerManageBedsPage() {
  const { propertyId, floorId, roomId } = useParams();
  const navigate = useNavigate();
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [photoRetry, setPhotoRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      void listOwnerPropertySummaries({
        limit: propertyId ? 1 : 20,
        offset: propertyId ? 0 : page * 20,
        propertyId,
        search: propertyId ? '' : search,
        status: propertyId ? 'ALL' : 'APPROVED',
      }).then((result) => {
        if (active) {
          setProperties(result.items);
          setTotal(result.totalCount);
        }
      }).catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Properties unavailable');
      }).finally(() => {
        if (active) setLoading(false);
      });
    }, propertyId ? 0 : 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [propertyId, page, search, refresh]);

  const property = propertyId ? properties.find((p) => p.id === propertyId) : null;
  const coverPhoto = property?.photos.find((photo) => photo.isCover && photo.uploadStatus === 'VERIFIED')
    ?? property?.photos.find((photo) => photo.uploadStatus === 'VERIFIED');

  useEffect(() => {
    let active = true;
    setPhotoUrl('');
    setPhotoError('');
    if (!coverPhoto) return () => { active = false; };
    if (coverPhoto.mediaUrl) {
      setPhotoUrl(coverPhoto.mediaUrl);
      return () => { active = false; };
    }
    void getPrivatePhotoUrls([coverPhoto.id]).then((resolved) => {
      if (!active) return;
      const result = resolved[coverPhoto.id];
      if (result?.url) setPhotoUrl(result.url);
      else setPhotoError(result?.error ?? 'Property photograph could not be loaded.');
    }).catch((reason: unknown) => {
      if (active) setPhotoError(reason instanceof Error ? reason.message : 'Property photograph could not be loaded.');
    });
    return () => { active = false; };
  }, [coverPhoto?.id, coverPhoto?.mediaUrl, photoRetry]);

  return (
    <main className="owner-inventory-page min-w-0 space-y-4 pb-24">
      {!propertyId && (
        <Link to="/owner/properties" className="inline-flex min-h-11 items-center font-semibold text-emerald-700 dark:text-emerald-300">
          ← My Properties
        </Link>
      )}

      {propertyId && property ? (
        <AnimatedSection delay={0}>
        <section className="owner-inventory-property-card">
          <Link
            to={`/owner/properties/${propertyId}`}
            aria-label="Back to property details"
            className="owner-inventory-back"
          >
            <ArrowLeft aria-hidden="true" />
          </Link>
          <div className="owner-inventory-property-photo">
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={`${property.propertyName} cover`}
                onError={() => { setPhotoUrl(''); setPhotoError('Property photograph could not be displayed.'); }}
              />
            ) : coverPhoto && !photoError ? (
              <Skeleton className="h-full w-full" />
            ) : (
              <span aria-hidden="true">{(property.propertyName ?? 'P').slice(0, 1).toUpperCase()}</span>
            )}
          </div>
          <div className="owner-inventory-property-copy">
            <p>Property Setup</p>
            <h1>{property.propertyName}</h1>
            <span>{property.propertyCode}</span>
            {photoError && coverPhoto && (
              <button type="button" onClick={() => setPhotoRetry((value) => value + 1)} className="owner-inventory-photo-retry">
                Photo unavailable · Retry
              </button>
            )}
          </div>
          <button type="button" onClick={() => navigate('/owner/floors-beds')} className="owner-inventory-switch">
            ⇄ Switch Property
          </button>
        </section>
        </AnimatedSection>
      ) : (
        <header>
          <h1 className="text-2xl font-bold">Manage Inventory</h1>
          <p className="text-sm text-slate-500">Select an approved property to manage its inventory.</p>
        </header>
      )}

      {loading ? (
        <div role="status" aria-label="Loading properties"><SkeletonCard className="h-40" /></div>
      ) : error ? (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
          {error}
          <button type="button" onClick={() => setRefresh((v) => v + 1)} className="ml-3 underline">
            Retry
          </button>
        </div>
      ) : propertyId ? (
        property ? (
          <PropertyInventoryPanel
            key={propertyId}
            propertyId={propertyId}
            initialFloor={floorId ?? ''}
            initialRoom={roomId ?? ''}
            readOnly={property.approvalStatus !== 'APPROVED'}
          />
        ) : (
          <p role="alert">Property not found or access denied.</p>
        )
      ) : (
        <>
          <label className="block text-sm">
            Find approved property
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              className="mt-1 min-h-11 w-full rounded-lg border bg-transparent px-3"
            />
          </label>
          {!properties.length && (
            <p className="text-sm text-slate-500">No approved properties found.</p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {properties.map((p) => (
              <Link
                key={p.id}
                to={`/owner/floors-beds/${p.id}`}
                className="rounded-xl border border-emerald-200 bg-white p-4 dark:border-emerald-900 dark:bg-slate-900"
              >
                <strong>{p.propertyName}</strong>
                <p className="text-xs text-slate-500">{p.propertyCode}</p>
                <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">
                  Manage Inventory →
                </p>
              </Link>
            ))}
          </div>
          <nav aria-label="Property selection pagination" className="flex justify-between">
            <button
              disabled={!page}
              type="button"
              onClick={() => setPage((v) => v - 1)}
              className="min-h-11 px-3 disabled:opacity-50"
            >
              Previous
            </button>
            <span className="text-sm">{total} properties</span>
            <button
              disabled={(page + 1) * 20 >= total}
              type="button"
              onClick={() => setPage((v) => v + 1)}
              className="min-h-11 px-3 disabled:opacity-50"
            >
              Next
            </button>
          </nav>
        </>
      )}
    </main>
  );
}
