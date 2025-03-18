// @author Mats Vanhamel (+ChatGPT)
// @date 2025-02-23
// Server functions for handling user authorization

import { Router } from 'express';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
//import { createUser } from '../servermodules/login.mjs';
import { Database, type Field } from '../simpledbms.mjs';
import { createUser, USERCOLLECTIONNAME, validLogin } from '../servermodules/login.mjs';

type cookie = { token: string };
export type auths = { write: boolean; read: boolean; admin: boolean };
export type tokenPayload = { username: string; auths: auths };
export const SECRET: string = 'secret';

type response = {
  succesful: boolean;
  message: string;
};
export type loginRequest = {
  username: string;
  password: string;
};
export type loginResponse = response;

export function createAuthRoutes(db: Database) {
  const router = Router();

  // Log in user, creating session token on success
  router.post('/login', async (req: Request, res: Response) => {
    const { username, password } = req.body as loginRequest;
    const status = await validLogin(db, username, password);
    if (status === 0) {
      await signuserin_and_redirect(db, username, res);
    } else if (status === -1 || status === -3) {
      res.render('error', { 'error-message': 'Invalid username' });
    } else if (status === -2) {
      res.render('error', { 'error-message': 'Invalid password' });
    } else {
      res.render('error', { 'error-message': 'Unknown Error' });
    }
  });

  // Sign up user
  router.post('/register', async (req, res) => {
    const { username, password } = req.body as loginRequest;
    const status = await createUser(db, username, password);
    if (status === 0) {
      await signuserin_and_redirect(db, username, res);
    } else if (status === -1) {
      res.render('error', { 'error-message': 'Username already exists' });
    } else res.render('error', { 'error-message': 'Unknown Error' });
  });

  // Get post info
  router.post('/me', (req, res) => {
    const token = (req.cookies as cookie).token;
    if (!token) {
      res.render('error', { 'error-message': 'Unauthorized' });
      return;
    }
    try {
      const decoded = jwt.verify(token, SECRET);
      res.json(decoded as tokenPayload);
    } catch {
      res.render('error', { 'error-message': 'Invalid Token' });
    }
  });

  // Get user info
  router.get('/me', (_req, res) => {
    res.render('profile.hbs', { title: 'Profile' });
  });

  // Get user management
  router.get('/user-management', (_req, res) => {
    res.render('user-management.hbs', { title: 'User Management center' });
  });

  // Logout, clearing session token
  router.post('/logout', (_req, res) => {
    res.clearCookie('token');
    res.redirect('/');
  });

  return router;
}

async function signuserin_and_redirect(db: Database, username: string, res: Response) {
  const auths: auths = {
    admin: ((await db.getField(USERCOLLECTIONNAME, username, 'admin')) as Field).value as boolean,
    read: ((await db.getField(USERCOLLECTIONNAME, username, 'read')) as Field).value as boolean,
    write: ((await db.getField(USERCOLLECTIONNAME, username, 'write')) as Field).value as boolean,
  };
  const unsignedToken = { username: username, auths: auths } as tokenPayload;
  const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '100s' });
  res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
  res.redirect('/');
}
