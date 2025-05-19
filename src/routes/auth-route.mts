// @author Mats Vanhamel (+ChatGPT)
// @date 2025-05-18
// Server functions for handling user authorization

import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Database, RECOVERABLE_ERROR_KEYWORD, type Field } from '../simpledbms.mjs';
import {
  AUTHFIELDNAME,
  createUser,
  decompressUserFlags,
  USERCOLLECTIONNAME,
  validLogin,
  type userAuth,
} from '../servermodules/auth.mjs';
import 'dotenv/config';
import type { NetworkNode, ReplicationNode } from '../sync.mjs';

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
export type registerRequest = loginRequest & {
  verifiedPassword: string;
};
export type loginResponse = response;
export const SECRET = (process.env['JWT_SECRET'] as string) || 'fallback';

export function createAuthRoutes(
  db: Database,
  replicationNode: ReplicationNode | undefined,
  replicationHosts: NetworkNode[],
) {
  const router = Router();

  const getLeaderString = () => {
    if (replicationNode === undefined || replicationNode.isLeader()) return '';
    const leader = replicationNode.getLeader();
    if (leader === undefined) return 'Unknown';
    // if the leader's IP is unique among replication nodes, don't show the port
    if (replicationHosts.filter((host) => host.address.ip === leader.ip).length === 1) {
      return leader.ip;
    } else {
      return `${leader.ip}:${leader.port}`;
    }
  };

  // Log in user, creating session token on success
  router.post('/login', async (req: Request, res: Response) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME]));
    const { username, password } = req.body as loginRequest;
    const status = await validLogin(db, username, password, transactionID);

    if (status === 0) {
      await signuserin_and_redirect(db, username, res, transactionID);
    } else if (status === -1 || status === -3) {
      res.render('login', {
        title: 'Login Page',
        error: 'Invalid username',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    } else if (status === -2) {
      res.render('login', {
        title: 'Login Page',
        error: 'Invalid password',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    } else {
      res.render('login', {
        title: 'Login Page',
        error: 'Unknown Error',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    }
    await db.commit(transactionID);
  });

  // Sign up user
  router.post('/register', async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME]));
    const { username, password, verifiedPassword } = req.body as registerRequest;
    if (password !== verifiedPassword) {
      res.render('register', {
        title: 'Register Page',
        error: 'passwords do not match',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
      await db.commit(transactionID);
      return;
    }
    const status = await createUser(db, username, password, transactionID);
    if (status === 0) {
      await signuserin_and_redirect(db, username, res, transactionID);
    } else if (status === -1) {
      res.render('register', {
        title: 'Register Page',
        error: 'Username already exists',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    } else
      res.render('register', {
        title: 'Register Page',
        error: 'Unknown error',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    await db.commit(transactionID);
  });

  // Logout, clearing session token
  router.post('/logout', (_req, res) => {
    res.clearCookie('token');
    res.redirect('/');
  });

  return router;
}

async function signuserin_and_redirect(
  db: Database,
  username: string,
  res: Response,
  transactionID: number | undefined,
) {
  const userAuth: string = ((await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID)) as Field)
    .value as string;

  const unsignedToken = { username: username, userAuth: userAuth } as tokenPayload;
  const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '1h' });
  res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
  res.redirect('/');
}

// Retrieve user authorization information from cookie in the form of a userAUth object
export function getAuthsFromCookie(req: Request): userAuth | undefined {
  const token = (req.cookies as cookie).token;
  if (!token) {
    throw new Error('Session token invalid ' + RECOVERABLE_ERROR_KEYWORD);
  }

  const decoded = jwt.verify(token, SECRET) as tokenPayload;
  return decompressUserFlags(decoded.userAuth);
}

// Retrieve user authorization information from database in the form of a userAUth object
export async function getAuthsFromDB(req: Request, db: Database): Promise<userAuth | undefined> {
  const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME]));
  const token = (req.cookies as cookie).token;
  if (!token) {
    await db.commit(transactionID);
    throw new Error('Session token invalid ' + RECOVERABLE_ERROR_KEYWORD);
  }

  const decoded = jwt.verify(token, SECRET) as tokenPayload;
  const username: string = decoded.username;
  const userAuth: string = ((await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID)) as Field)
    .value as string;

  await db.commit(transactionID);
  return decompressUserFlags(userAuth);
}

// middleware route to check if user is authenticated
export function isAuthenticated(req: Request, res: Response, next: NextFunction) {
  const token = (req.cookies as cookie).token;
  if (!token) {
    return res.redirect('/login');
  }
  try {
    const decoded = jwt.verify(token, SECRET);
    res.locals['user'] = decoded;
    next();
  } catch {
    return res.redirect('/login');
  }
}
