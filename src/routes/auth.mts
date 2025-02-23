// @author Mats Vanhamel (+ChatGPT)
// @date 2025-02-23
// Server functions for handling user authorization

import { Router } from 'express';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
//import { createUser } from '../servermodules/login.mjs';
import { Database } from '../simpledbms.mjs';

type cookie = { token: string };
export type auths = { write: boolean; read: boolean; admin: boolean };
export type user = { username: string; passwordHash: string; auths: auths };
export type tokenPayload = { username: string; auths: auths };

type response = {
  succesful: boolean;
  message: string;
};
export type loginRequest = {
  username: string;
  password: string;
};
export type loginResponse = response;

export function createAuthRoutes(_db: Database) {
  const router = Router();
  const users: user[] = [];
  const SECRET: string = 'secret';

  // Log in user, creating session token on success
  router.post('/login', async (req: Request, res: Response) => {
    const { username, password } = req.body as loginRequest;
    const user = users.find((u) => u.username === username);
    const auths = user?.auths;

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ message: 'Invalid credentials' });
    }
    const unsignedToken = { username: username, auths: auths } as tokenPayload;
    const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '1h' });
    res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
    res.json({ succesful: true, message: 'Logged in successfully' } as loginResponse);
    return;
  });

  // Sign up user
  router.post('/register', async (req, res) => {
    const { username, password } = req.body as loginRequest;
    const passwordHash = await bcrypt.hash(password, 10);
    const newUser = {
      username: username,
      passwordHash: passwordHash,
      auths: { admin: false, read: true, write: false },
    };
    users.push(newUser);
    res.json({ succesful: true, message: 'User created' } as loginResponse);
  });

  // Get user info
  router.get('/me', (req, res) => {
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
  router.post('/logout', (_req, res) => {
    res.clearCookie('token');
    res.json({ message: 'Logged out' });
  });

  return router;
}
