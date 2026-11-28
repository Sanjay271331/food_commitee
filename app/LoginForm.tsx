'use client';
// app/LoginForm.tsx
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field } from '@/components/Field';
import { PasswordField } from '@/components/PasswordField';
import { Button } from '@/components/Button';

export function LoginForm() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ domainId: '', gmail: '', secret: '' });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm(f => ({ ...f, [e.target.name]: e.target.value }));
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (res.ok) {
        router.push('/dashboard');
      } else {
        setError(data.error ?? 'Login failed');
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Field
        label="Domain ID"
        name="domainId"
        value={form.domainId}
        onChange={handleChange}
        placeholder="e.g. NG01"
        required
      />
      <Field
        label="Gmail ID"
        name="gmail"
        type="email"
        inputMode="email"
        value={form.gmail}
        onChange={handleChange}
        placeholder="you@gmail.com"
        required
      />
      <PasswordField
        label="Team Secret Code"
        name="secret"
        value={form.secret}
        onChange={handleChange}
        placeholder="Enter team secret code"
        required
      />

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <Button type="submit" loading={loading} disabled={loading}>
        {loading ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  );
}
