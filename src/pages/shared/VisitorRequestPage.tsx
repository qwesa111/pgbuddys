import React from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';

export function VisitorRequestPage() {
  const { requestId } = useParams();
  const { user, role, loading } = useAuth();
  if (loading) return <p role="status" className="p-6">Restoring your session...</p>;
  if (!user) return <main className="p-6"><h1>Visitor request details are private</h1><p>Sign in to the authorized tenant or owner account to open this request.</p><Link to="/auth">Sign in</Link></main>;
  if (role !== 'TENANT' && role !== 'PG_OWNER') return <p role="alert" className="p-6">This request is unavailable for your account.</p>;
  return <Navigate replace to={`/${role === 'TENANT' ? 'tenant' : 'owner'}/visitors/${requestId}`} />;
}
