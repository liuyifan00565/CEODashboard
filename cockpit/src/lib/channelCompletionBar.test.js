import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLOR } from './format.js';
import {
  channelCompletionBarBackground,
  shouldUseChannelCompletionWarnFill,
} from './channelCompletionBar.js';

test('uses red below 80, purple from 80 to 119.9, and gold at 120 percent or above', () => {
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 120 }, '#E7E2FF'),
    COLOR.goldGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 119.9 }, '#E7E2FF'),
    COLOR.goodGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 112 }, '#E7E2FF'),
    COLOR.goodGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 100 }, '#E7E2FF'),
    COLOR.goodGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 87.5 }, '#E7E2FF'),
    COLOR.goodGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'south', completion: 80 }, '#E7E2FF'),
    COLOR.goodGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'east', completion: 70 }, '#E7E2FF'),
    COLOR.warnGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'agent', completion: 55 }, '#E7E2FF'),
    COLOR.warnGradient
  );
});

test('keeps non-four-region rows on the original progress gradient rule', () => {
  assert.equal(
    channelCompletionBarBackground({ key: 'online-01', completion: 70 }, '#E7E2FF'),
    COLOR.warnGradient
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'delivery-01', completion: 56 }, '#E7E2FF'),
    COLOR.warnGradient
  );
});

test('uses the red warning fill class whenever a channel row is under target', () => {
  assert.equal(shouldUseChannelCompletionWarnFill({ key: 'online', completion: 100 }), false);
  assert.equal(shouldUseChannelCompletionWarnFill({ key: 'south', completion: 80 }), false);
  assert.equal(shouldUseChannelCompletionWarnFill({ key: 'east', completion: 70 }), true);
  assert.equal(shouldUseChannelCompletionWarnFill({ key: 'east', warn: true }), true);
  assert.equal(shouldUseChannelCompletionWarnFill({ key: 'delivery-01', warn: true }), true);
});
