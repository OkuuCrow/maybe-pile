/**
 * Wires the 2.3 (Polish Pack) services. Used by main.ts and the test harnesses so
 * production and tests share the same graph.
 */
import type { ServiceContext } from './context';
import type { ArtworkService } from './artwork-service';
import type { PileTimeService } from './pile-time-service';
import type { ProviderService } from './provider-service';
import { LinkAddService } from './link-add-service';
import { LinuxIntegrationService, type LinuxIntegrationDeps } from './linux-integration';
import { MarkdownExportService } from './markdown-export-service';
import { PolishService } from './polish-service';

export interface Pack23Deps {
  providers: ProviderService;
  pileTime: PileTimeService;
  artwork: ArtworkService;
  linux: LinuxIntegrationDeps;
}

export function createPack23Services(ctx: ServiceContext, d: Pack23Deps) {
  return {
    polish: new PolishService(ctx, d.pileTime),
    linkAdd: new LinkAddService(ctx, d.providers),
    markdown: new MarkdownExportService(ctx, d.artwork),
    linux: new LinuxIntegrationService(d.linux),
  };
}

export type Pack23Services = ReturnType<typeof createPack23Services>;
