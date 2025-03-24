// @author Mats Vanhamel (+ChatGPT)
// @date 2025-02-23
// Server functions for handling user authorization

import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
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
  transactionID: string;
};
export type loginResponse = response;
export const SECRET: string = 'secret';

export function createAuthRoutes(db: Database) {
  const router = Router();

  // Log in user, creating session token on success
  router.post('/login', async (req: Request, res: Response) => {
    const { username, password, transactionID } = req.body as loginRequest;
    const parsedID = parseInt(transactionID);

    const status = await validLogin(db, username, password, parsedID);
    if (status === 0) {
      await signuserin_and_redirect(db, username, parsedID, res);
    } else if (status === -1 || status === -3) {
      res.render('login', { title: 'Login Page', error: 'Invalid username' });
    } else if (status === -2) {
      res.render('login', { title: 'Login Page', error: 'Invalid password' });
    } else {
      res.render('login', { title: 'Login Page', error: 'Unknown Error' });
    }
  });

  // Sign up user
  router.post('/register', async (req, res) => {
    console.log('registration running');
    const { username, password, transactionID } = req.body as loginRequest;
    const parsedID = parseInt(transactionID);

    const status = await createUser(db, username, password, parsedID);
    if (status === 0) {
      await signuserin_and_redirect(db, username, parsedID, res);
    } else if (status === -1) {
      res.render('register', { title: 'Register Page', error: 'Username already exists' });
    } else res.render('register', { title: 'Register Page', error: 'Unknown error' });
  });

  // Get post info -> unused i think (Eknoor)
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
  router.get('/me', isAuthenticated, (_req, res) => {
    res.render('profile.hbs', { title: 'Profile' });
  });

  // Logout, clearing session token
  router.post('/logout', (_req, res) => {
    console.log('logout running');
    res.clearCookie('token');
    res.redirect('/');
  });

  return router;
}

async function signuserin_and_redirect(db: Database, username: string, parsedID: number, res: Response) {
  const userAuth: string = ((await db.getField(USERCOLLECTIONNAME, username, 'auths', parsedID)) as Field)
    .value as string;
  const unsignedToken = { username: username, userAuth: userAuth } as tokenPayload;
  const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '1h' });
  res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });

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

// middleware route to check if user is authenticated
export function isAuthenticated(req: Request, res: Response, next: NextFunction) {
  const token = (req.cookies as cookie).token;
  if (!token) {
    res.redirect('/login'); // Redirect to login page if not authenticated
    return;
  }
  try {
    jwt.verify(token, SECRET);
    return next();
  } catch {
    res.redirect('/login'); // Redirect to login page if not authenticated -> TODO:  ERROR : INVALID TOKEN optionaly to add
  }
}
