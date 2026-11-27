'use strict';
module.exports = {
  prefix: 'zovoBazelview',
  triesKey: 'zovoBazelview.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditBuildGraph', title: 'Audit Bazel & Buck2 targets & flags', command: 'zovoBazelview.auditBuildGraph' },
    { id: 'diffBuildConfig', title: 'Compare two Bazel or Buck2 files', command: 'zovoBazelview.diffBuildConfig' },
    { id: 'exportTargetGraph', title: 'Export target graph & module inventory', command: 'zovoBazelview.exportTargetGraph' },
  ],
};
