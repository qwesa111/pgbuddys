import React, { useEffect, useMemo, useState } from 'react';
import { FileCheck2, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { usePGFinder } from '../../context/PGFinderContext';
import {
  ActionBtn,
  ConfirmDialog,
  KpiCard,
  ModalSheet,
  StatusText,
} from '../../components/ui/Primitives';
import { AdminDataTable, TableColumn } from '../../components/ui/AdminDataTable';
import { UnifiedDocumentRecord } from '../../types/pgfinder';
import { supabase } from '../../lib/supabase';

type IdentityRow = {
  id: string;
  owner_id: string;
  revision: number;
  status: 'PENDING' | 'APPROVED' | 'CORRECTION_REQUIRED' | 'REJECTED';
  full_name: string;
  email: string;
  mobile_number: string;
  submitted_at: string;
  media_count: number;
};

type IdentityDetails = {
  verification: { id: string; revision: number; status: string; submitted_at: string; reviewed_at: string | null; review_reason: string | null };
  personal: { fullName: string; email: string; mobileNumber: string } | null;
  media: Array<{ id: string; category: 'PHOTO' | 'DOCUMENT'; document_type: string | null; filename: string; mime: string; bytes: number; capture_source: string | null; verified_at: string | null }>;
};

type DocTab =
  | 'all'
  | 'Owner'
  | 'Property'
  | 'Tenant'
  | 'pending'
  | 'verified'
  | 'rejected';

export const AdminDocumentsPage: React.FC = () => {
  const {
    unifiedDocuments,
    logDocumentAccess,
    adminReviewUnifiedDocument,
    archiveOrDeleteUnifiedDocument,
  } = usePGFinder();

  const [tab, setTab] = useState<DocTab>('all');
  const [filters, setFilters] = useState<Record<string, string>>({
    category: 'ALL',
    status: 'ALL',
  });
  const [previewDoc, setPreviewDoc] = useState<UnifiedDocumentRecord | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [actionConfirm, setActionConfirm] = useState<{
    doc: UnifiedDocumentRecord;
    nextStatus: UnifiedDocumentRecord['verificationStatus'];
  } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<UnifiedDocumentRecord | null>(null);
  const [banner, setBanner] = useState('');
  const [documentTab, setDocumentTab] = useState<'owner' | 'tenant'>('owner');
  const [identityRows, setIdentityRows] = useState<IdentityRow[]>([]);
  const [identityTotal, setIdentityTotal] = useState(0);
  const [identityStatus, setIdentityStatus] = useState('PENDING');
  const [identitySearch, setIdentitySearch] = useState('');
  const [identityPage, setIdentityPage] = useState(0);
  const [identityLoading, setIdentityLoading] = useState(false);
  const [identityDetails, setIdentityDetails] = useState<IdentityDetails | null>(null);
  const [identityDetailsLoading, setIdentityDetailsLoading] = useState(false);
  const [identityDecisionBusy, setIdentityDecisionBusy] = useState(false);

  const loadIdentityRows = async () => {
    setIdentityLoading(true);
    const { data, error } = await supabase.rpc('admin_owner_identity_list_v1', {
      p_search: identitySearch || null,
      p_status: identityStatus,
      p_limit: 25,
      p_offset: identityPage * 25,
    });
    if (!error) {
      const result = data as { items?: IdentityRow[]; total?: number };
      setIdentityRows(result.items ?? []);
      setIdentityTotal(result.total ?? 0);
    } else {
      setBanner(error.message);
    }
    setIdentityLoading(false);
  };

  useEffect(() => {
    if (documentTab === 'owner') void loadIdentityRows();
  }, [documentTab, identityStatus, identitySearch, identityPage]);

  const openIdentityDetails = async (id: string) => {
    setIdentityDetailsLoading(true);
    const { data, error } = await supabase.rpc('admin_owner_identity_details_v1', { p_verification_id: id });
    if (error) setBanner(error.message);
    else setIdentityDetails(data as IdentityDetails);
    setIdentityDetailsLoading(false);
  };

  const decideIdentity = async (decision: 'APPROVED' | 'CORRECTION_REQUIRED' | 'REJECTED') => {
    if (!identityDetails) return;
    const reason = decision === 'APPROVED' ? null : window.prompt(decision === 'REJECTED' ? 'Rejection reason' : 'Correction reason');
    if (decision !== 'APPROVED' && !reason?.trim()) return;
    setIdentityDecisionBusy(true);
    const { error } = await supabase.rpc('admin_owner_identity_decide_v1', {
      p_verification_id: identityDetails.verification.id,
      p_decision: decision,
      p_reason: reason?.trim() ?? null,
    });
    if (error) setBanner(error.message);
    else {
      setBanner(decision === 'APPROVED' ? 'Owner identity approved.' : decision === 'CORRECTION_REQUIRED' ? 'Correction requested.' : 'Owner identity rejected.');
      setIdentityDetails(null);
      await loadIdentityRows();
    }
    setIdentityDecisionBusy(false);
  };

  const secureIdentityMedia = async (mediaId: string) => {
    const session = (await supabase.auth.getSession()).data.session;
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/owner-identity-media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session?.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'read', mediaId, adminRead: true }),
    });
    if (!response.ok) {
      setBanner('Secure document could not be opened.');
      return;
    }
    const payload = await response.json() as { url: string };
    window.open(payload.url, '_blank', 'noopener,noreferrer');
  };

  const activeDocs = useMemo(
    () => unifiedDocuments.filter((d) => !d.archived),
    [unifiedDocuments]
  );

  const counts = useMemo(() => {
    return {
      total: activeDocs.length,
      pending: activeDocs.filter((d) => d.verificationStatus === 'Pending').length,
      underReview: activeDocs.filter((d) => d.verificationStatus === 'Under Review').length,
      verified: activeDocs.filter((d) => d.verificationStatus === 'Verified').length,
      rejected: activeDocs.filter((d) => d.verificationStatus === 'Rejected').length,
      replacement: activeDocs.filter((d) => d.verificationStatus === 'Replacement Required').length,
    };
  }, [activeDocs]);

  const tabFiltered = useMemo(() => {
    return activeDocs.filter((d) => {
      if (tab === 'Owner' || tab === 'Property' || tab === 'Tenant') {
        if (d.category !== tab) return false;
      } else if (tab === 'pending') {
        if (d.verificationStatus !== 'Pending' && d.verificationStatus !== 'Under Review') return false;
      } else if (tab === 'verified') {
        if (d.verificationStatus !== 'Verified') return false;
      } else if (tab === 'rejected') {
        if (d.verificationStatus !== 'Rejected' && d.verificationStatus !== 'Replacement Required') return false;
      }
      if (filters.category !== 'ALL' && d.category !== filters.category) return false;
      if (filters.status !== 'ALL' && d.verificationStatus !== filters.status) return false;
      return true;
    });
  }, [activeDocs, tab, filters]);

  const openPreview = (doc: UnifiedDocumentRecord) => {
    logDocumentAccess(doc.id);
    setReviewRemarks(doc.rejectionOrReplacementNote || '');
    setPreviewDoc(doc);
  };

  const columns: TableColumn<UnifiedDocumentRecord>[] = [
    {
      key: 'id',
      label: 'Doc ID',
      sortable: true,
      sortValue: (d) => d.id,
      csvValue: (d) => d.id,
      render: (d) => <span className="font-mono-num text-[11px] text-[#64748B]">{d.id}</span>,
    },
    {
      key: 'category',
      label: 'Category',
      sortable: true,
      sortValue: (d) => d.category,
      csvValue: (d) => d.category,
      render: (d) => <span className="font-medium">{d.category}</span>,
    },
    {
      key: 'ownerOrTenantName',
      label: 'Submitted By / Property',
      sortable: true,
      sortValue: (d) => d.ownerOrTenantName,
      csvValue: (d) => `${d.ownerOrTenantName}${d.propertyName ? ` (${d.propertyName})` : ''}`,
      render: (d) => (
        <div>
          <div className="font-semibold text-[#111827] dark:text-[#F9FAFB]">{d.ownerOrTenantName}</div>
          {d.propertyName && <div className="text-[11px] text-[#64748B]">{d.propertyName}</div>}
        </div>
      ),
    },
    {
      key: 'documentType',
      label: 'Document Type & File',
      sortable: true,
      sortValue: (d) => d.documentType,
      csvValue: (d) => `${d.documentType} (${d.fileName})`,
      render: (d) => (
        <div>
          <div className="font-medium">{d.documentType}</div>
          <div className="text-[11px] text-[#64748B] font-mono-num">{d.fileName}</div>
        </div>
      ),
    },
    {
      key: 'uploadedAt',
      label: 'Uploaded Date',
      sortable: true,
      sortValue: (d) => d.uploadedAt,
      csvValue: (d) => d.uploadedAt,
      render: (d) => <span className="font-mono-num text-[#64748B]">{d.uploadedAt}</span>,
    },
    {
      key: 'verificationStatus',
      label: 'Status',
      sortable: true,
      sortValue: (d) => d.verificationStatus,
      csvValue: (d) => d.verificationStatus,
      render: (d) => <StatusText status={d.verificationStatus} />,
    },
    {
      key: 'verifiedBy',
      label: 'Reviewed By',
      sortable: true,
      sortValue: (d) => d.verifiedBy || '—',
      csvValue: (d) => d.verifiedBy || '—',
      render: (d) => (
        <div className="text-[11px] text-[#64748B]">
          <div>{d.verifiedBy || 'Unreviewed'}</div>
          {d.verifiedAt && <div className="font-mono-num">{d.verifiedAt}</div>}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (d) => (
        <div className="flex items-center justify-end gap-1">
          <ActionBtn kind="view" compact title="Inspect Document (Logs Audit Access)" onClick={() => openPreview(d)} />
          {d.verificationStatus !== 'Verified' && (
            <ActionBtn
              kind="approve"
              compact
              title="Verify Document"
              onClick={() => setActionConfirm({ doc: d, nextStatus: 'Verified' })}
            />
          )}
          {d.verificationStatus !== 'Rejected' && (
            <ActionBtn
              kind="reject"
              compact
              title="Reject / Request Replacement"
              onClick={() => setActionConfirm({ doc: d, nextStatus: 'Replacement Required' })}
            />
          )}
          <ActionBtn kind="delete" compact title="Archive Document" onClick={() => setArchiveTarget(d)} />
        </div>
      ),
    },
  ];

  const activePreview = previewDoc
    ? unifiedDocuments.find((d) => d.id === previewDoc.id) || previewDoc
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold font-display">Unified Verification Document Center</h1>
          <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-0.5">
            Verify owner KYC, property authorizations, and tenant ID proofs. Every inspection creates an immutable Document Access audit entry.
          </p>
        </div>
      </div>

      <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] flex items-center gap-2 text-xs text-[#64748B] dark:text-[#9CA3AF]">
        <ShieldAlert className="w-4 h-4 text-[#047857] dark:text-[#34D399] shrink-0" />
        <span>
          Private document handling: Raw Aadhaar/PAN strings are redacted; documents are retained in private object storage buckets and linked property records remain non-deletable once verified.
        </span>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setDocumentTab('owner')} className={`px-4 py-2 rounded-xl text-sm font-semibold ${documentTab === 'owner' ? 'bg-[#047857] text-white' : 'border'}`}>Owner Identity Verification</button>
        <button type="button" onClick={() => setDocumentTab('tenant')} className={`px-4 py-2 rounded-xl text-sm font-semibold ${documentTab === 'tenant' ? 'bg-[#047857] text-white' : 'border'}`}>Tenant Documents</button>
      </div>

      {banner && (
        <div className="p-3 rounded-xl border border-[#059669]/30 bg-[#059669]/10 text-[#059669] dark:text-[#34D399] text-xs flex items-center justify-between gap-2">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} className="font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {documentTab === 'owner' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {(['PENDING', 'APPROVED', 'CORRECTION_REQUIRED', 'REJECTED'] as const).map((status) => (
              <button type="button" key={status} onClick={() => { setIdentityStatus(status); setIdentityPage(0); }}
                className="rounded-2xl border bg-white p-4 text-left dark:bg-[#111827]">
                <span className="text-xs text-[#64748B]">{status.replaceAll('_', ' ')}</span>
                <strong className="mt-1 block text-xl">{status === identityStatus ? identityTotal : '—'}</strong>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-64 flex-1">
              <Search size={15} className="absolute left-3 top-3 text-[#64748B]" />
              <input value={identitySearch} onChange={(event) => { setIdentitySearch(event.target.value); setIdentityPage(0); }}
                placeholder="Search owner name, email or mobile" className="h-10 w-full rounded-xl border pl-9 pr-3 text-sm" />
            </label>
            <select value={identityStatus} onChange={(event) => { setIdentityStatus(event.target.value); setIdentityPage(0); }}
              className="h-10 rounded-xl border px-3 text-sm">
              <option value="PENDING">Pending Review</option>
              <option value="APPROVED">Approved</option>
              <option value="CORRECTION_REQUIRED">Correction Required</option>
              <option value="REJECTED">Rejected</option>
            </select>
            <button type="button" onClick={() => void loadIdentityRows()} className="inline-flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-semibold">
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
          {identityLoading ? <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" /> : identityRows.length ? (
            <div className="overflow-x-auto rounded-2xl border">
              <table className="w-full text-left text-xs">
                <thead><tr className="border-b"><th className="p-3">Owner</th><th className="p-3">Contact</th><th className="p-3">Documents</th><th className="p-3">Submitted</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr></thead>
                <tbody>{identityRows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="p-3 font-semibold">{row.full_name}</td>
                    <td className="p-3">{row.email}<div>{row.mobile_number}</div></td>
                    <td className="p-3">{row.media_count}</td>
                    <td className="p-3">{row.submitted_at ? new Date(row.submitted_at).toLocaleString() : '—'}</td>
                    <td className="p-3">{row.status}</td>
                    <td className="p-3"><button type="button" onClick={() => void openIdentityDetails(row.id)} className="rounded-xl border px-3 py-2 font-semibold">{row.status === 'PENDING' ? 'Review Details' : 'View Details'}</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-[#64748B]">No owner identity requests found.</div>}
          <div className="flex justify-between text-xs">
            <button type="button" disabled={identityPage === 0} onClick={() => setIdentityPage((page) => Math.max(0, page - 1))} className="rounded-xl border px-3 py-2 disabled:opacity-50">Previous</button>
            <span>Page {identityPage + 1} · {identityTotal} requests</span>
            <button type="button" disabled={(identityPage + 1) * 25 >= identityTotal} onClick={() => setIdentityPage((page) => page + 1)} className="rounded-xl border px-3 py-2 disabled:opacity-50">Next</button>
          </div>
        </section>
      )}

      {documentTab === 'tenant' && <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {(
          [
            { id: 'all', label: 'All Documents' },
            { id: 'Owner', label: 'Owner Documents' },
            { id: 'Property', label: 'Property Documents' },
            { id: 'Tenant', label: 'Tenant Documents' },
            { id: 'pending', label: 'Pending Verification' },
            { id: 'verified', label: 'Verified Documents' },
            { id: 'rejected', label: 'Rejected / Replacement' },
          ] as { id: DocTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-[#047857] text-white dark:bg-[#34D399] dark:text-[#0B1220]'
                : 'bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#374151] text-[#64748B] dark:text-[#9CA3AF]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>}

      {documentTab === 'tenant' && <AdminDataTable
        data={tabFiltered}
        columns={columns}
        rowKey={(d) => d.id}
        searchPlaceholder="Search document ID, owner/tenant name, property, document type..."
        searchExtractor={(d) => `${d.id} ${d.ownerOrTenantName} ${d.propertyName || ''} ${d.documentType} ${d.fileName}`}
        filters={[
          {
            key: 'category',
            label: 'Category',
            options: [
              { label: 'Owner', value: 'Owner' },
              { label: 'Property', value: 'Property' },
              { label: 'Tenant', value: 'Tenant' },
            ],
          },
          {
            key: 'status',
            label: 'Verification Status',
            options: [
              { label: 'Pending', value: 'Pending' },
              { label: 'Under Review', value: 'Under Review' },
              { label: 'Verified', value: 'Verified' },
              { label: 'Rejected', value: 'Rejected' },
              { label: 'Replacement Required', value: 'Replacement Required' },
            ],
          },
        ]}
        filterValues={filters}
        onFilterChange={(k, v) => setFilters((p) => ({ ...p, [k]: v }))}
        onClearFilters={() => setFilters({ category: 'ALL', status: 'ALL' })}
        exportFilename="unified-documents-export.csv"
      />}

      {identityDetailsLoading && <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />}
      {identityDetails && (
        <ModalSheet open onClose={() => setIdentityDetails(null)} title="Owner Identity Verification" subtitle={`Revision ${identityDetails.verification.revision} · ${identityDetails.personal?.fullName || ''}`} maxWidth="max-w-3xl">
          <div className="space-y-4 text-sm">
            <section className="rounded-2xl border p-4">
              <h2 className="font-bold">Personal Details</h2>
              <p>{identityDetails.personal?.fullName}</p>
              <p>{identityDetails.personal?.email}</p>
              <p>{identityDetails.personal?.mobileNumber}</p>
              <p className="mt-2 text-xs text-[#64748B]">Submitted {identityDetails.verification.submitted_at ? new Date(identityDetails.verification.submitted_at).toLocaleString() : '—'}</p>
            </section>
            <section className="rounded-2xl border p-4 space-y-3">
              <h2 className="font-bold">Submitted Media</h2>
              {identityDetails.media.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                  <div><strong>{item.document_type || 'Owner Photograph'}</strong><div className="text-xs text-[#64748B]">{item.filename} · {(item.bytes / 1024).toFixed(1)} KB</div></div>
                  <button type="button" onClick={() => void secureIdentityMedia(item.id)} className="rounded-xl border px-3 py-2 text-xs font-semibold">Secure View</button>
                </div>
              ))}
            </section>
            {identityDetails.verification.status === 'PENDING' && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={identityDecisionBusy} onClick={() => void decideIdentity('APPROVED')} className="min-h-10 rounded-xl bg-emerald-600 px-4 font-semibold text-white">Approve</button>
                <button type="button" disabled={identityDecisionBusy} onClick={() => void decideIdentity('CORRECTION_REQUIRED')} className="min-h-10 rounded-xl border border-amber-500 px-4 font-semibold text-amber-700">Request Correction</button>
                <button type="button" disabled={identityDecisionBusy} onClick={() => void decideIdentity('REJECTED')} className="min-h-10 rounded-xl border border-red-500 px-4 font-semibold text-red-700">Reject</button>
              </div>
            )}
          </div>
        </ModalSheet>
      )}

      {/* View / Review Document Modal */}
      <ModalSheet
        open={Boolean(activePreview)}
        onClose={() => setPreviewDoc(null)}
        title={activePreview ? `Document Review · ${activePreview.documentType}` : 'Document Preview'}
        subtitle={activePreview ? `${activePreview.id} · ${activePreview.ownerOrTenantName}` : ''}
      >
        {activePreview && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#374151] bg-[#F8FAFC] dark:bg-[#0B1220] text-center space-y-2">
              <FileCheck2 className="w-9 h-9 mx-auto text-[#047857] dark:text-[#34D399]" />
              <div className="font-semibold text-sm">{activePreview.fileName}</div>
              <div className="text-[#64748B]">
                Private Document Preview Card · Access logged for Super Admin audit trail
              </div>
              <StatusText status={activePreview.verificationStatus} />
            </div>

            <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl border border-[#E2E8F0] dark:border-[#374151]">
              <div><span className="text-[#64748B]">Category:</span> {activePreview.category}</div>
              <div><span className="text-[#64748B]">Uploaded:</span> <span className="font-mono-num">{activePreview.uploadedAt}</span></div>
              <div><span className="text-[#64748B]">Submitted By:</span> {activePreview.ownerOrTenantName}</div>
              <div><span className="text-[#64748B]">Property:</span> {activePreview.propertyName || 'N/A'}</div>
              {activePreview.verifiedBy && (
                <div className="col-span-2">
                  <span className="text-[#64748B]">Last Reviewed:</span> {activePreview.verifiedBy} ({activePreview.verifiedAt})
                </div>
              )}
            </div>

            <div>
              <label className="block font-medium mb-1">Verification Remarks / Reason</label>
              <textarea
                rows={3}
                value={reviewRemarks}
                onChange={(e) => setReviewRemarks(e.target.value)}
                placeholder="Add reviewer comments (required for rejection or replacement request)..."
                className="w-full p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-[#F8FAFC] dark:bg-[#1F2937]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  adminReviewUnifiedDocument(activePreview.id, 'Under Review', reviewRemarks.trim() || undefined);
                  setBanner(`Marked ${activePreview.documentType} as Under Review.`);
                }}
                className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#374151] font-semibold"
              >
                Mark Under Review
              </button>
              <button
                type="button"
                onClick={() => {
                  adminReviewUnifiedDocument(activePreview.id, 'Verified', reviewRemarks.trim() || 'Verified by Super Admin.');
                  setBanner(`Verified ${activePreview.documentType} for ${activePreview.ownerOrTenantName}.`);
                  setPreviewDoc(null);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#059669] text-white font-semibold"
              >
                Verify Document
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!reviewRemarks.trim()) {
                    setBanner('Enter remarks before requesting replacement.');
                    return;
                  }
                  adminReviewUnifiedDocument(activePreview.id, 'Replacement Required', reviewRemarks.trim());
                  setBanner(`Requested replacement for ${activePreview.documentType}.`);
                  setPreviewDoc(null);
                }}
                className="px-3 py-2 rounded-xl border border-[#D97706] text-[#D97706] font-semibold"
              >
                Request Replacement
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!reviewRemarks.trim()) {
                    setBanner('Enter rejection reason before rejecting.');
                    return;
                  }
                  adminReviewUnifiedDocument(activePreview.id, 'Rejected', reviewRemarks.trim());
                  setBanner(`Rejected ${activePreview.documentType}.`);
                  setPreviewDoc(null);
                }}
                className="px-3 py-2 rounded-xl border border-[#DC2626] text-[#DC2626] font-semibold"
              >
                Reject
              </button>
            </div>
          </div>
        )}
      </ModalSheet>

      <ConfirmDialog
        open={Boolean(actionConfirm)}
        onClose={() => setActionConfirm(null)}
        title={
          actionConfirm?.nextStatus === 'Verified'
            ? `Verify ${actionConfirm.doc.documentType}`
            : `Request Replacement for ${actionConfirm?.doc.documentType || 'Document'}`
        }
        description={
          actionConfirm?.nextStatus === 'Verified'
            ? `Confirm verification of ${actionConfirm.doc.fileName} submitted by ${actionConfirm.doc.ownerOrTenantName}.`
            : `Notify ${actionConfirm?.doc.ownerOrTenantName} that a clearer or updated document upload is required.`
        }
        confirmLabel={actionConfirm?.nextStatus === 'Verified' ? 'Verify Document' : 'Request Replacement'}
        tone={actionConfirm?.nextStatus === 'Verified' ? 'primary' : 'warning'}
        requireReason={actionConfirm?.nextStatus !== 'Verified'}
        onConfirm={(reason) => {
          if (actionConfirm) {
            adminReviewUnifiedDocument(
              actionConfirm.doc.id,
              actionConfirm.nextStatus,
              reason || 'Verified by Super Admin.'
            );
            setBanner(`Updated ${actionConfirm.doc.documentType} to ${actionConfirm.nextStatus}.`);
          }
          setActionConfirm(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title="Archive Document"
        description="Verified or property-linked documents are archived for compliance retention rather than permanently deleted."
        confirmLabel="Confirm Archive"
        tone="warning"
        onConfirm={() => {
          if (archiveTarget) {
            const res = archiveOrDeleteUnifiedDocument(archiveTarget.id);
            setBanner(res.message);
          }
          setArchiveTarget(null);
        }}
      />
    </div>
  );
};
