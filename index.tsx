
/**
 * @fileoverview Control real time music with text prompts - Miami 80s Edition
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {css, CSSResultGroup, html, LitElement, svg} from 'lit';
import {customElement, property, query, state} from 'lit/decorators.js';
import {classMap} from 'lit/directives/class-map.js';
import {styleMap} from 'lit/directives/style-map.js';

import {
  GoogleGenAI,
} from '@google/genai';
import {decode, decodeAudioData} from './utils';

// Initialize the GoogleGenAI client with the mandatory API key from process.env.API_KEY
const ai = new GoogleGenAI({
  apiKey: process.env.API_KEY,
});
let model = 'lyria-realtime-exp';

interface Prompt {
  readonly promptId: string;
  readonly color: string;
  text: string;
  weight: number;
}

type PlaybackState = 'stopped' | 'playing' | 'loading' | 'paused';

/** Throttles a callback to be called at most once per `freq` milliseconds. */
function throttle(func: (...args: unknown[]) => void, delay: number) {
  let lastCall = 0;
  return (...args: unknown[]) => {
    const now = Date.now();
    const timeSinceLastCall = now - lastCall;
    if (timeSinceLastCall >= delay) {
      func(...args);
      lastCall = now;
    }
  };
}

const PROMPT_TEXT_PRESETS = [
  '1980s Synth Pop',
  'Miami Sunset',
  'Cruising to the Beach',
  'Lush Analog Pads',
  'Driving LinnDrum',
  'Glistening Arpeggios',
  'Electric Piano Chords',
  'Warm June Breeze',
  'Neon City Lights',
  'Side-chained Bass',
  'Retro Lead Synth',
  'Echoing Toms',
  'Saxophone Hook',
  'Tropical House',
  'Synthwave',
  'Ocean Spray',
];

const COLORS = [
  '#ff00ff', // Neon Pink
  '#00ffff', // Electric Cyan
  '#ff8c00', // Sunset Orange
  '#7000ff', // Royal Purple
  '#00ff9f', // Seafoam Green
  '#ff0055', // Hot Pink
  '#5d00ff', // Deep Violet
  '#ffee00', // Bright Yellow
];

function getUnusedRandomColor(usedColors: string[]): string {
  const availableColors = COLORS.filter((c) => !usedColors.includes(c));
  if (availableColors.length === 0) {
    return COLORS[Math.floor(Math.random() * COLORS.length)];
  }
  return availableColors[Math.floor(Math.random() * availableColors.length)];
}

// WeightSlider component
@customElement('weight-slider')
class WeightSlider extends LitElement {
  // Fix: Removed override modifier as it was causing issues with base class detection in the current environment
  static styles = css`
    :host {
      cursor: ns-resize;
      position: relative;
      height: 100%;
      display: flex;
      justify-content: center;
      flex-direction: column;
      align-items: center;
      padding: 5px;
    }
    .scroll-container {
      width: 100%;
      flex-grow: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
    }
    .value-display {
      font-size: 1.3vmin;
      color: #fff;
      text-shadow: 0 0 5px rgba(255,255,255,0.5);
      margin: 0.5vmin 0;
      user-select: none;
      text-align: center;
    }
    .slider-container {
      position: relative;
      width: 12px;
      height: 100%;
      background-color: rgba(0, 0, 0, 0.4);
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      overflow: hidden;
    }
    #thumb {
      position: absolute;
      bottom: 0;
      left: 0;
      width: 100%;
      border-radius: 0;
      box-shadow: 0 0 15px currentColor;
      transition: box-shadow 0.2s;
    }
  ` as CSSResultGroup;

  @property({type: Number}) value = 0;
  @property({type: String}) color = '#000';

  @query('.scroll-container') private scrollContainer!: HTMLDivElement;

  private handlePointerDown(e: PointerEvent) {
    e.preventDefault();
    const containerBounds = this.scrollContainer.getBoundingClientRect();
    const move = (moveEvent: PointerEvent) => {
      const trackHeight = containerBounds.height;
      const relativeY = moveEvent.clientY - containerBounds.top;
      const normalizedValue = 1 - Math.max(0, Math.min(trackHeight, relativeY)) / trackHeight;
      this.value = normalizedValue * 2;
      // Fix: Cast to any to access dispatchEvent because inheritance from EventTarget is not being correctly resolved
      (this as any).dispatchEvent(new CustomEvent<number>('input', {detail: this.value}));
    };
    
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {once: true});
    move(e);
  }

  private handleWheel(e: WheelEvent) {
    e.preventDefault();
    this.value = Math.max(0, Math.min(2, this.value + e.deltaY * -0.005));
    // Fix: Cast to any to access dispatchEvent
    (this as any).dispatchEvent(new CustomEvent<number>('input', {detail: this.value}));
  }

  // Fix: Removed override modifier
  render() {
    const thumbHeightPercent = (this.value / 2) * 100;
    const thumbStyle = styleMap({
      height: `${thumbHeightPercent}%`,
      backgroundColor: this.color,
      color: this.color,
      display: this.value > 0.01 ? 'block' : 'none',
    });

    return html`
      <div
        class="scroll-container"
        @pointerdown=${this.handlePointerDown}
        @wheel=${this.handleWheel}>
        <div class="slider-container">
          <div id="thumb" style=${thumbStyle}></div>
        </div>
        <div class="value-display">${this.value.toFixed(2)}</div>
      </div>
    `;
  }
}

// Base class for icon buttons.
class IconButton extends LitElement {
  // Fix: Removed override modifier
  static styles = css`
    :host {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }
    :host(:hover) svg {
      transform: scale(1.1);
    }
    svg {
      width: 100%;
      height: 100%;
      transition: transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    .hitbox {
      pointer-events: all;
      position: absolute;
      width: 65%;
      aspect-ratio: 1;
      top: 9%;
      border-radius: 50%;
      cursor: pointer;
    }
  ` as CSSResultGroup;

  protected renderIcon() { return svg``; }

  private renderSVG() {
    return html` <svg width="140" height="140" viewBox="0 -10 140 150" fill="none">
      <circle cx="70" cy="56" r="48" fill="rgba(0,0,0,0.3)" />
      <circle cx="70" cy="56" r="46.5" stroke="rgba(255,255,255,0.2)" stroke-width="2" />
      <circle cx="70" cy="56" r="45" fill="rgba(255,255,255,0.05)" />
      ${this.renderIcon()}
    </svg>`;
  }

  // Fix: Removed override modifier
  render() {
    return html`${this.renderSVG()}<div class="hitbox"></div>`;
  }
}

@customElement('play-pause-button')
export class PlayPauseButton extends IconButton {
  @property({type: String}) playbackState: PlaybackState = 'stopped';

  static override styles = [
    IconButton.styles,
    css`
      .loader { stroke: #00ffff; stroke-width: 4; stroke-linecap: round; animation: spin linear 1s infinite; transform-origin: center; transform-box: fill-box; }
      @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(359deg); } }
      path { filter: drop-shadow(0 0 5px rgba(255,255,255,0.8)); }
    `,
  ];

  override renderIcon() {
    if (this.playbackState === 'playing') {
      return svg`<path d="M65 40 H70 V72 H65 Z M78 40 H83 V72 H78 Z" fill="#fff" transform="translate(-4, 0)"/>`;
    } else if (this.playbackState === 'loading') {
      return svg`<path class="loader" d="M70,76c-11,0-20-9-20-20s9-20,20-20s20,9,20,20" />`;
    } else {
      return svg`<path d="M60 76V36L90 56L60 76Z" fill="#fff" />`;
    }
  }
}

@customElement('reset-button')
export class ResetButton extends IconButton {
  override renderIcon() {
    return svg`<path fill="#fff" d="M70,80c-13.2,0-24-10.8-24-24s10.8-24,24-24h1l-4,4l3,3l9-9l-9-9l-3,3l4,4h-1c-16.5,0-30,13.5-30,30s13.5,30,30,30s30-13.5,30-30h-6C94,69.2,83.2,80,70,80z"/>`;
  }
}

@customElement('add-prompt-button')
export class AddPromptButton extends IconButton {
  override renderIcon() {
    return svg`<path d="M67 40 H73 V53 H86 V59 H73 V72 H67 V59 H54 V53 H67 Z" fill="#fff" />`;
  }
}

@customElement('toast-message')
class ToastMessage extends LitElement {
  // Fix: Removed override modifier
  static styles = css`
    .toast {
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: linear-gradient(90deg, #ff00ff, #00ffff);
      color: white;
      padding: 12px 24px;
      border-radius: 50px;
      display: flex;
      align-items: center;
      gap: 15px;
      font-weight: bold;
      box-shadow: 0 0 20px rgba(255, 0, 255, 0.5);
      z-index: 100;
      transition: transform 0.5s cubic-bezier(0.19, 1, 0.22, 1);
    }
    .toast:not(.showing) { transform: translate(-50%, -150%); }
    button { background: none; border: none; color: white; cursor: pointer; font-size: 1.2em; }
  `;
  @property({type: String}) message = '';
  @property({type: Boolean}) showing = false;
  show(message: string) { this.showing = true; this.message = message; setTimeout(() => this.hide(), 5000); }
  hide() { this.showing = false; }
  // Fix: Removed override modifier
  render() { return html`<div class=${classMap({showing: this.showing, toast: true})}>${this.message}<button @click=${this.hide}>✕</button></div>`; }
}

@customElement('prompt-controller')
class PromptController extends LitElement {
  // Fix: Removed override modifier
  static styles = css`
    .prompt {
      position: relative;
      height: 100%;
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      background: rgba(42, 42, 42, 0.7);
      backdrop-filter: blur(10px);
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      transition: border-color 0.3s;
    }
    .prompt:hover { border-color: rgba(255, 255, 255, 0.3); }
    .remove-button {
      position: absolute;
      top: 8px;
      right: 8px;
      background: rgba(255,255,255,0.1);
      color: #fff;
      border: none;
      border-radius: 50%;
      width: 24px;
      height: 24px;
      cursor: pointer;
      opacity: 0.6;
    }
    .remove-button:hover { opacity: 1; background: #ff0055; }
    weight-slider { flex: 1; width: 100%; padding: 15px 10px; }
    .controls { height: 60px; width: 100%; padding: 0 10px 10px; display: flex; align-items: center; }
    #text {
      width: 100%;
      color: #fff;
      text-align: center;
      font-size: 1.6vmin;
      font-family: 'Segoe UI', system-ui, sans-serif;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 1px;
      outline: none;
      overflow-y: auto;
    }
  `;

  @property({type: String}) promptId = '';
  @property({type: String}) text = '';
  @property({type: Number}) weight = 0;
  @property({type: String}) color = '';
  @query('weight-slider') private weightInput!: WeightSlider;
  @query('#text') private textInput!: HTMLSpanElement;

  private updateText() {
    const newText = this.textInput.textContent?.trim() || this.text;
    this.text = newText;
    // Fix: Cast to any to access dispatchEvent
    (this as any).dispatchEvent(new CustomEvent('prompt-changed', {detail: {promptId: this.promptId, text: this.text, weight: this.weight, color: this.color}}));
  }

  // Fix: Removed override modifier
  render() {
    return html`<div class="prompt">
      <button class="remove-button" @click=${() => (this as any).dispatchEvent(new CustomEvent('prompt-removed', {detail: this.promptId, bubbles: true, composed: true}))}>×</button>
      <weight-slider .value=${this.weight} .color=${this.color} @input=${(e:any) => {this.weight = e.detail; this.updateText();}}></weight-slider>
      <div class="controls">
        <span id="text" contenteditable="plaintext-only" @blur=${this.updateText}>${this.text}</span>
      </div>
    </div>`;
  }
}

@customElement('settings-controller')
class SettingsController extends LitElement {
  // Fix: Removed override modifier
  static styles = css`
    :host {
      display: block;
      padding: 15px;
      background: rgba(0,0,0,0.5);
      border-radius: 12px;
      color: #eee;
      font-size: 1.4vmin;
    }
    .row { display: flex; gap: 20px; flex-wrap: wrap; margin-bottom: 10px; }
    .setting { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 120px; }
    label { display: flex; justify-content: space-between; font-weight: bold; color: #00ffff; }
    input[type=range] { accent-color: #ff00ff; cursor: pointer; }
    .advanced-toggle { cursor: pointer; color: #888; text-decoration: underline; margin-top: 10px; font-size: 0.9em; }
    .advanced { display: none; }
    .advanced.visible { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; padding-top: 15px; border-top: 1px solid rgba(255,255,255,0.1); margin-top: 10px; }
    select, input[type=number] { background: #222; color: #fff; border: 1px solid #444; padding: 4px; border-radius: 4px; }
  `;

  @state() private config: any = { temperature: 1.1, topK: 40, guidance: 5.0, musicGenerationMode: 'QUALITY', bpm: 115 };
  @state() showAdvanced = false;

  public resetToDefaults() { this.config = { temperature: 1.1, topK: 40, guidance: 5.0, musicGenerationMode: 'QUALITY', bpm: 115 }; this.dispatch(); }

  private dispatch() { 
    // Fix: Cast to any to access dispatchEvent
    (this as any).dispatchEvent(new CustomEvent('settings-changed', {detail: this.config, bubbles: true, composed: true})); 
  }

  private update(key: string, val: any) { this.config = {...this.config, [key]: val}; this.dispatch(); }

  // Fix: Removed override modifier
  render() {
    return html`
      <div class="row">
        <div class="setting">
          <label>Temperature <span>${this.config.temperature?.toFixed(1)}</span></label>
          <input type="range" min="0" max="3" step="0.1" .value=${this.config.temperature} @input=${(e:any) => this.update('temperature', Number(e.target.value))}>
        </div>
        <div class="setting">
          <label>Guidance <span>${this.config.guidance?.toFixed(1)}</span></label>
          <input type="range" min="0" max="8" step="0.1" .value=${this.config.guidance} @input=${(e:any) => this.update('guidance', Number(e.target.value))}>
        </div>
        <div class="setting">
          <label>BPM <span>${this.config.bpm}</span></label>
          <input type="range" min="60" max="180" .value=${this.config.bpm} @input=${(e:any) => this.update('bpm', Number(e.target.value))}>
        </div>
      </div>
      <div class="advanced-toggle" @click=${() => this.showAdvanced = !this.showAdvanced}>${this.showAdvanced ? 'Hide' : 'Show'} Advanced</div>
      <div class="advanced ${this.showAdvanced ? 'visible' : ''}">
        <div class="setting"><label>Seed</label><input type="number" placeholder="Auto" @input=${(e:any) => this.update('seed', e.target.value ? Number(e.target.value) : undefined)}></div>
        <div class="setting">
            <label>Scale</label>
            <select @change=${(e:any) => this.update('scale', e.target.value)}>
                <option value="SCALE_UNSPECIFIED">Auto</option>
                <option value="C_MAJOR_A_MINOR">C Major</option>
                <option value="D_MAJOR_B_MINOR">D Major</option>
                <option value="E_MAJOR_D_FLAT_MINOR">E Major</option>
                <option value="G_MAJOR_E_MINOR">G Major</option>
                <option value="A_MAJOR_G_FLAT_MINOR">A Major</option>
            </select>
        </div>
        <div class="setting">
            <label>Mode</label>
            <select @change=${(e:any) => this.update('musicGenerationMode', e.target.value)}>
                <option value="QUALITY">Quality</option>
                <option value="DIVERSITY">Diversity</option>
            </select>
        </div>
      </div>
    `;
  }
}

@customElement('prompt-dj')
class PromptDj extends LitElement {
  // Fix: Removed override modifier
  static styles = css`
    :host { height: 100%; width: 100%; display: flex; flex-direction: column; box-sizing: border-box; padding: 20px; font-family: 'Segoe UI', sans-serif; }
    #background { position: absolute; inset: 0; z-index: -1; background: #050510; }
    header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
    h1 { color: #fff; font-size: 3vmin; margin: 0; letter-spacing: 4px; text-transform: uppercase; text-shadow: 0 0 10px #ff00ff, 0 0 20px #ff00ff; }
    .prompts-area { display: flex; flex: 1; gap: 20px; overflow: hidden; margin-bottom: 20px; align-items: center; justify-content: center; }
    #prompts-container { display: flex; gap: 20px; height: 100%; padding: 10px; overflow-x: auto; scrollbar-width: none; align-items: center; }
    #prompts-container::-webkit-scrollbar { display: none; }
    prompt-controller { height: 70vmin; width: 18vmin; flex-shrink: 0; }
    .controls-footer { display: flex; flex-direction: column; gap: 15px; align-items: center; }
    .playback-btns { display: flex; gap: 10px; align-items: center; }
    play-pause-button, reset-button, add-prompt-button { width: 10vmin; }
  `;

  @property({type: Object}) private prompts: Map<string, Prompt>;
  private nextPromptId: number = 100;
  private session: any;
  private audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({sampleRate: 48000});
  private outputNode = this.audioContext.createGain();
  private nextStartTime = 0;
  @state() private playbackState: PlaybackState = 'stopped';
  @state() private filteredPrompts = new Set<string>();

  @query('settings-controller') private settingsController!: SettingsController;
  @query('toast-message') private toastMessage!: ToastMessage;

  constructor(prompts: Map<string, Prompt>) {
    super();
    this.prompts = prompts;
    this.outputNode.connect(this.audioContext.destination);
  }

  // Fix: Removed override modifier
  async firstUpdated() {
    await this.connect();
    this.updateSession();
  }

  private async connect() {
    // Note: ai.live.music is specialized API for music models like Lyria in GenAI SDK
    this.session = await (ai as any).live.music.connect({
      model,
      callbacks: {
        onmessage: async (e: any) => {
          if (e.serverContent?.audioChunks) {
            if (this.playbackState !== 'playing' && this.playbackState !== 'loading') return;
            const buffer = await decodeAudioData(decode(e.serverContent.audioChunks[0].data), this.audioContext, 48000, 2);
            const source = this.audioContext.createBufferSource();
            source.buffer = buffer;
            source.connect(this.outputNode);
            if (this.nextStartTime === 0) {
                this.nextStartTime = this.audioContext.currentTime + 1.5;
                setTimeout(() => this.playbackState = 'playing', 1500);
            }
            if (this.nextStartTime < this.audioContext.currentTime) { this.nextStartTime = 0; this.playbackState = 'loading'; return; }
            source.start(this.nextStartTime);
            this.nextStartTime += buffer.duration;
          }
          if (e.filteredPrompt) this.toastMessage.show(`Filtered: ${e.filteredPrompt.text}`);
        },
        onerror: () => { this.playbackState = 'stopped'; this.toastMessage.show("Connection Error"); },
        onclose: () => { this.playbackState = 'stopped'; }
      }
    });
  }

  private updateSession = throttle(async () => {
    const weightedPrompts = Array.from(this.prompts.values())
        .filter(p => p.weight > 0)
        .map(p => ({text: p.text, weight: p.weight}));
    try {
        await this.session?.setWeightedPrompts({ weightedPrompts });
    } catch (e: any) { this.toastMessage.show(e.message); }
  }, 300);

  private handlePlayPause() {
    if (this.playbackState === 'playing') {
      this.session.pause();
      this.playbackState = 'paused';
      this.nextStartTime = 0;
    } else {
      this.audioContext.resume();
      this.session.play();
      this.playbackState = 'loading';
    }
  }

  private async handleReset() {
    this.session.resetContext();
    this.settingsController.resetToDefaults();
    this.nextStartTime = 0;
  }

  private makeBackground() {
    const bg: string[] = [];
    [...this.prompts.values()].forEach((p, i) => {
      if (p.weight < 0.1) return;
      const x = (i % 4) * 25 + 12;
      const y = Math.floor(i / 4) * 50 + 25;
      bg.push(`radial-gradient(circle at ${x}% ${y}%, ${p.color}${Math.floor(p.weight * 40).toString(16).padStart(2,'0')} 0%, transparent 60%)`);
    });
    return bg.length ? bg.join(', ') : 'none';
  }

  // Fix: Removed override modifier
  render() {
    return html`
      <div id="background" style=${styleMap({backgroundImage: this.makeBackground()})}></div>
      <header>
        <h1>Miami 80s Cruiser</h1>
      </header>
      <div class="prompts-area">
        <div id="prompts-container">
          ${[...this.prompts.values()].map(p => html`
            <prompt-controller .promptId=${p.promptId} .text=${p.text} .weight=${p.weight} .color=${p.color}
              @prompt-changed=${(e:any) => { this.prompts.set(p.promptId, e.detail); this.updateSession(); (this as any).requestUpdate(); }}
              @prompt-removed=${(e:any) => { this.prompts.delete(e.detail); this.updateSession(); (this as any).requestUpdate(); }}>
            </prompt-controller>
          `)}
        </div>
        <add-prompt-button @click=${() => {
          const id = `p-${this.nextPromptId++}`;
          this.prompts.set(id, {promptId: id, text: 'New Synth', weight: 0.5, color: getUnusedRandomColor([...this.prompts.values()].map(v => v.color))});
          // Fix: Cast to any to access requestUpdate
          (this as any).requestUpdate();
        }}></add-prompt-button>
      </div>
      <div class="controls-footer">
        <settings-controller @settings-changed=${(e:any) => this.session?.setMusicGenerationConfig({musicGenerationConfig: e.detail})}></settings-controller>
        <div class="playback-btns">
            <play-pause-button .playbackState=${this.playbackState} @click=${this.handlePlayPause}></play-pause-button>
            <reset-button @click=${this.handleReset}></reset-button>
        </div>
      </div>
      <toast-message></toast-message>
    `;
  }
}

function getStoredPrompts(): Map<string, Prompt> {
  const defaults = [
    { text: "1980s Miami Synth Pop", weight: 1.2, color: "#ff00ff" },
    { text: "Sunset Beach Cruise", weight: 0.8, color: "#00ffff" },
    { text: "Driving Analog Bassline", weight: 1.0, color: "#ff8c00" },
    { text: "Warm Summer Breeze", weight: 0.5, color: "#7000ff" }
  ];
  return new Map(defaults.map((d, i) => [`p-${i}`, {promptId: `p-${i}`, ...d}]));
}

document.body.innerHTML = '';
// Fix: Cast to any for appendChild as the compiler fails to recognize PromptDj as a Node
document.body.appendChild(new PromptDj(getStoredPrompts()) as any);
