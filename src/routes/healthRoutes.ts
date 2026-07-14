import { Router, Request, Response } from 'express';
import { pool } from '../db';

const router = Router();

router.get('/health', async (_req: Request, res: Response) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(503).json({ status: 'error', error: (err as Error).message });
  }
});

export default router;
