// @author Mats Vanhamel (+ChatGPT)
// @date 2025-02-23
// Server functions for handling user authorization

import { Router } from 'express';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Database, type Field } from '../simpledbms.mjs';
import {
  createUser,
  decompressUserFlags,
  USERCOLLECTIONNAME,
  validLogin,
  type userAuth,
} from '../servermodules/login.mjs';

type cookie = { token: string };
export type tokenPayload = { username: string; userAuth: string };

type response = {
  succesful: boolean;
  message: string;
};
export type loginRequest = {
  username: string;
  password: string;
};
export type loginResponse = response;
export const SECRET: string = 'secret';

export function createAuthRoutes(db: Database) {
  const router = Router();

  // Log in user, creating session token on success
  router.post('/api/login/:transactionID', async (req: Request, res: Response) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const { username, password } = req.body as loginRequest;
    const status = await validLogin(db, username, password, parsedID);
    if (status === 0) {
      const userAuth: string = ((await db.getField(USERCOLLECTIONNAME, username, 'auths', parsedID)) as Field)
        .value as string;
      const unsignedToken = { username: username, userAuth: userAuth } as tokenPayload;
      const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '1h' });
      res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
      res.json({ succesful: true, message: 'Logged in successfully' } as loginResponse);
    } else if (status === -1 || status === -3) {
      res.render('error', { 'error-message': 'Invalid username' });
    } else if (status === -2) {
      res.render('error', { 'error-message': 'Invalid password' });
    } else {
      res.render('error', { 'error-message': 'Unknown Error' });
    }
  });

  // Sign up user
  router.post('/api/register/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const { username, password } = req.body as loginRequest;
    const status = await createUser(db, username, password, parsedID);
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

  // Logout, clearing session token
  router.post('/api/logout/:transactionID', (_req, res) => {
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

export function getAuthsFromCookie(req: Request): userAuth | undefined {
  const token = (req.cookies as cookie).token;
  if (!token) {
    throw new Error('Session token invalid');
  }

  const decoded = jwt.verify(token, SECRET) as tokenPayload;
  return decompressUserFlags(decoded.userAuth);
}
