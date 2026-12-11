import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const columns = 'name,username,role,firm_name,pages,tabs';
const cookieName = 'fms_admin';
const sessionSeconds = 8 * 60 * 60;
const sign = (payload, key) => createHmac('sha256', key)
  .update('fms-admin-session:').update(payload).digest('base64url');

function setCookie(req, res, value, maxAge) {
  const secure = process.env.VERCEL_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `${cookieName}=${value}; Path=/api/manage-users; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
}

function readAdmin(req, key) {
  const prefix = `${cookieName}=`;
  const cookie = req.headers.cookie?.split(';').map(value => value.trim())
    .find(value => value.startsWith(prefix));
  const [payload, signature, extra] = cookie?.slice(prefix.length).split('.') || [];
  if (!payload || !signature || extra !== undefined) return null;
  const actual = Buffer.from(signature);
  const expected = Buffer.from(sign(payload, key));
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  const { username, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return expires > Date.now() ? username : null;
}

export default function handler(req, res) {
  return manageUsers(req, res, process.env);
}

export async function manageUsers(req, res, env) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json') ||
      req.headers['sec-fetch-site'] === 'cross-site') {
    return res.status(403).json({ error: 'Expected a same-origin JSON request.' });
  }

  const { action, username, password, originalUsername, user } = req.body || {};
  if (action === 'logout') {
    setCookie(req, res, '', 0);
    return res.status(204).end();
  }

  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ error: 'User Management backend is not configured.' });

  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    if (action === 'login') {
      setCookie(req, res, '', 0);
      if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return res.status(400).json({ error: 'Invalid credentials.' });
      }
      const { data, error } = await db.rpc('srv_login', { p_username: username, p_password: password });
      if (error) throw error;
      if (data?.length !== 1 || data[0].role?.toLowerCase() !== 'admin') {
        return res.status(403).json({ error: 'Administrator access is required.' });
      }
      const payload = Buffer.from(JSON.stringify({
        username: data[0].username,
        expires: Date.now() + sessionSeconds * 1000,
      })).toString('base64url');
      setCookie(req, res, `${payload}.${sign(payload, key)}`, sessionSeconds);
      return res.status(204).end();
    }

    const admin = readAdmin(req, key);
    if (!admin) return res.status(401).json({ error: 'Sign out and sign in again to open User Management.' });
    const table = () => db.from('app_users');
    const { data: roles, error: roleError } = await table().select('role').eq('username', admin).limit(2);
    if (roleError) throw roleError;
    if (roles?.length !== 1 || roles[0].role?.toLowerCase() !== 'admin') {
      setCookie(req, res, '', 0);
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    if (action === 'list') {
      const users = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await table().select(columns).order('username').range(offset, offset + pageSize - 1);
        if (error) throw error;
        users.push(...data);
        if (data.length < pageSize) return res.status(200).json({ users });
      }
    }

    const fields = [...columns.split(','), 'password'];
    if ((action !== 'add' && action !== 'edit') ||
        !user || typeof user !== 'object' || Array.isArray(user) ||
        !Object.keys(user).length || Object.entries(user).some(([field, value]) =>
          !fields.includes(field) || typeof value !== 'string' || (field !== 'tabs' && !value.trim())) ||
        (action === 'add' && fields.some(field => !Object.hasOwn(user, field))) ||
        (action === 'edit' && (typeof originalUsername !== 'string' || !originalUsername))) {
      return res.status(400).json({ error: 'Check the required user fields.' });
    }

    if (action === 'edit') {
      const { data: matches, error } = await table().select('username').eq('username', originalUsername).limit(2);
      if (error) throw error;
      if (matches.length !== 1) return res.status(409).json({ error: 'Refresh the user list and try again.' });
    }
    const values = { ...user };
    if (values.username) values.username = values.username.trim();
    const write = action === 'add' ? table().insert(values) : table().update(values).eq('username', originalUsername);
    const { error } = await write.select('username').single();
    if (error?.code === '23505') return res.status(409).json({ error: 'This username is already in use.' });
    if (error) throw error;
    return res.status(200).json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Supabase could not complete the User Management request.' });
  }
}
