// @author Mats Vanhamel (+ChatGPT)
// @date 2025-02-23
// Server functions for handling user authorization

import { Router } from 'express';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
//import { createUser } from '../servermodules/login.mjs';
import { Database, RECOVERABLE_ERROR_KEYWORD, type Field } from '../simpledbms.mjs';
import {
  createUser,
  decompressUserFlags,
  USERCOLLECTIONNAME,
  validLogin,
  type userAuth,
} from '../servermodules/login.mjs';
import { endSession } from '../user-interface/html-util.mjs';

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
  router.post('/api/login', async (req: Request, res: Response) => {
    const { username, password } = req.body as loginRequest;
    const status = await validLogin(db, username, password);
    if (status === 0) {
      const userAuth: string = ((await db.getField(USERCOLLECTIONNAME, username, 'auths')) as Field).value as string;
      const unsignedToken = { username: username, userAuth: userAuth } as tokenPayload;
      const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '1h' });
      res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
      res.json({ succesful: true, message: 'Logged in successfully' } as loginResponse);
    } else if (status === -1 || status === -3) {
      res.json({ succesful: false, message: 'Invalid Username' });
    } else if (status === -2) {
      res.json({ succesful: false, message: 'Invalid Password' });
    } else {
      res.json({ succesful: false, message: 'Unkown Error' });
    }
  });

  // Sign up user
  router.post('/api/register', async (req, res) => {
    const { username, password } = req.body as loginRequest;
    const status = await createUser(db, username, password);
    if (status === 0) {
      res.json({ succesful: true, message: 'User created' } as loginResponse);
    } else if (status === -1) {
      res.json({ succesful: false, message: 'Username already exists' } as loginResponse);
    } else res.json({ succesful: false, message: 'Unknown error' } as loginResponse);
  });

  // Get user info
  router.get('/api/me', (req, res) => {
    const token = (req.cookies as cookie).token;
    if (!token) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }
    try {
      const decoded = jwt.verify(token, SECRET);
      res.json(decoded as tokenPayload);
    } catch {
      res.status(401).json({ message: 'Invalid token' });
    }
  });

  // Logout, clearing session token
  router.post('/api/logout', (_req, res) => {
    res.clearCookie('token');
    res.json({ message: 'Logged out' });
  });

  return router;
}

export function getAuthsFromCookie(req: Request): userAuth | undefined {
  const token = (req.cookies as cookie).token;
  if (!token) {
    endSession();
    throw new Error('Session token invalid' + RECOVERABLE_ERROR_KEYWORD);
  }

  const decoded = jwt.verify(token, SECRET) as tokenPayload;
  return decompressUserFlags(decoded.userAuth);
}
