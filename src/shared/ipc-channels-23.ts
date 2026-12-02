/**
 * 2.3 (Polish Pack) channels. Dependency-free like ipc-channels.ts so the sandboxed
 * preload stays tiny. Spread into API_SHAPE.
 */
export const API_SHAPE_23 = {
  linux: {
    integrationStatus: 'linux:integrationStatus',
    integrationPreview: 'linux:integrationPreview',
    integrationApply: 'linux:integrationApply',
    integrationRemove: 'linux:integrationRemove',
  },
  favorites: { set: 'favorites:set', list: 'favorites:list' },
  drops: {
    reasons: 'drops:reasons',
    saveReason: 'drops:saveReason',
    archiveReason: 'drops:archiveReason',
    forItem: 'drops:forItem',
    setForItems: 'drops:setForItems',
    stats: 'drops:stats',
  },
  waiting: {
    get: 'waiting:get',
    set: 'waiting:set',
    clear: 'waiting:clear',
    acknowledge: 'waiting:acknowledge',
    list: 'waiting:list',
  },
  insights: { finishBy: 'insights:finishBy', onThisDay: 'insights:onThisDay', weekend: 'insights:weekend' },
  limits: { status: 'limits:status', checkStart: 'limits:checkStart', inProgress: 'limits:inProgress' },
  mdExport: { chooseFolder: 'mdExport:chooseFolder', preview: 'mdExport:preview', write: 'mdExport:write' },
  linkAdd: { resolve: 'linkAdd:resolve' },
} as const;
