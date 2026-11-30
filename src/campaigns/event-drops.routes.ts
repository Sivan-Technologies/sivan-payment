import type { FastifyInstance, FastifyReply } from 'fastify';
import { eventDropsService, EventDropError, type EventDropStatus } from './event-drops.service.js';

function handleEventDropError(reply: FastifyReply, err: any) {
  if (err instanceof EventDropError) {
    return reply.code(err.statusCode).send({
      status: 'error',
      error: { code: err.code, message: err.message },
    });
  }
  return reply.code(500).send({
    status: 'error',
    error: { code: 'INTERNAL_ERROR', message: err?.message || 'Unexpected Event Drop error.' },
  });
}

export async function eventDropsRoutes(app: FastifyInstance) {
  app.get('/api/admin/event-drops', async (_request, reply) => {
    try {
      const campaigns = await eventDropsService.listCampaigns();
      const enriched = await Promise.all(
        campaigns.map(async (c) => {
          const eligible = await eventDropsService.getEligibleUsersInWindow(c.windowStartAt, c.windowEndAt);
          const winners = await eventDropsService.listWinners(c.id);
          return {
            ...c,
            eligibleCount: eligible.length,
            winners,
          };
        })
      );
      return reply.send({ status: 'ok', campaigns: enriched });
    } catch (err) {
      return handleEventDropError(reply, err);
    }
  });

  app.post<{
    Body: {
      title: string;
      windowStartAt: string;
      windowEndAt: string;
      totalBudgetNgn: number;
      rewardPerWinnerNgn: number;
      withdrawalFeeNgn?: number;
      status?: 'DRAFT' | 'ACTIVE';
    };
  }>('/api/admin/event-drops', async (request, reply) => {
    try {
      const actor = String(request.headers['x-sivan-admin-email'] || 'admin');
      const body = request.body || ({} as any);
      const campaign = await eventDropsService.createCampaign({
        title: body.title,
        windowStartAt: body.windowStartAt,
        windowEndAt: body.windowEndAt,
        totalBudgetNgn: Number(body.totalBudgetNgn),
        rewardPerWinnerNgn: Number(body.rewardPerWinnerNgn),
        withdrawalFeeNgn: body.withdrawalFeeNgn !== undefined ? Number(body.withdrawalFeeNgn) : 0,
        status: body.status,
        createdBy: actor,
      });
      return reply.code(201).send({ status: 'ok', campaign });
    } catch (err) {
      return handleEventDropError(reply, err);
    }
  });

  app.patch<{
    Params: { id: string };
    Body: {
      title?: string;
      windowStartAt?: string;
      windowEndAt?: string;
      totalBudgetNgn?: number;
      rewardPerWinnerNgn?: number;
      withdrawalFeeNgn?: number;
      status?: EventDropStatus;
    };
  }>('/api/admin/event-drops/:id', async (request, reply) => {
    try {
      const updated = await eventDropsService.updateCampaign(request.params.id, request.body || {});
      return reply.send({ status: 'ok', campaign: updated });
    } catch (err) {
      return handleEventDropError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/admin/event-drops/:id', async (request, reply) => {
    try {
      const campaign = await eventDropsService.getCampaign(request.params.id);
      if (!campaign) {
        throw new EventDropError(404, 'CAMPAIGN_NOT_FOUND', 'Event campaign not found.');
      }
      const eligible = await eventDropsService.getEligibleUsersInWindow(campaign.windowStartAt, campaign.windowEndAt);
      const winners = await eventDropsService.listWinners(campaign.id);
      return reply.send({
        status: 'ok',
        campaign,
        eligibleCount: eligible.length,
        eligiblePreview: eligible.slice(0, 50),
        winners,
      });
    } catch (err) {
      return handleEventDropError(reply, err);
    }
  });

  app.post<{ Params: { id: string } }>('/api/admin/event-drops/:id/draw', async (request, reply) => {
    try {
      const actor = String(request.headers['x-sivan-admin-email'] || 'admin');
      const result = await eventDropsService.drawWinners(request.params.id, actor);
      return reply.send({ status: 'ok', ...result });
    } catch (err) {
      return handleEventDropError(reply, err);
    }
  });

  app.post<{ Params: { id: string; winnerId: string } }>(
    '/api/admin/event-drops/:id/winners/:winnerId/replace',
    async (request, reply) => {
      try {
        const actor = String(request.headers['x-sivan-admin-email'] || 'admin');
        const result = await eventDropsService.replaceWinner(
          request.params.id,
          request.params.winnerId,
          actor
        );
        return reply.send({ status: 'ok', ...result });
      } catch (err) {
        return handleEventDropError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string } }>('/api/admin/event-drops/:id/approve', async (request, reply) => {
    try {
      const actor = String(request.headers['x-sivan-admin-email'] || 'admin');
      const result = await eventDropsService.approveAndDisburse(request.params.id, actor);
      return reply.send({ status: 'ok', ...result });
    } catch (err) {
      return handleEventDropError(reply, err);
    }
  });
}
