// Requests about Hatch's own bar and sheets go to home's ui.json (SPEC 3.4).
import { expect, test } from 'bun:test';
import { isHatchUiRequest } from '../src/classify.mjs';

test('bar and Changes requests are Hatch UI requests', () => {
  for (const t of [
    'make the bar smaller and left-aligned',
    'move the Hatch bar to the right',
    'make the bar more transparent',
    'show the Changes cards as a grid',
    'hide the pictures in the changes list',
    'make the sheets rounder',
    'the ask bar should say Hey',
    'make the ready dot a ring',
    'stop notifying me when my apps are ready',
    'turn off the notifications when a change is done',
    'hide the working ring',
  ])
    expect({ t, ui: isHatchUiRequest(t) }).toEqual({ t, ui: true });
});

test('app requests are not', () => {
  for (const t of [
    'add a bar chart of my steps',
    'make the progress bar bigger',
    'make me a chocolate bar tracker',
    'make the title bigger',
    'show a list of my workouts',
    'make the tab bar smaller',
    'the bar',
    'show the history list as a grid',
    'make the settings screen bigger',
    'notify me when my laundry is done',
    'make me an app that notifies me when my apps are ready',
    'add a ready button',
  ])
    expect({ t, ui: isHatchUiRequest(t) }).toEqual({ t, ui: false });
});
