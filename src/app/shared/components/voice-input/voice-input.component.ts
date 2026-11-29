import type { OnInit, OnDestroy} from '@angular/core';
import { Component, EventEmitter, Output, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { DropdownDataService } from '@services/dropdown-data.service';
import { LoggerService } from '@services/logger.service';
import { PermissionService } from '@services/permission.service';
import { VoiceSuggestionService } from '@services/voice-suggestion.service';
import { VoicePatternProcessorService } from '@services/voice-pattern-processor.service';
import { CommonModule } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import type { IVoiceParseResult } from '@interfaces/external/voice-parse-result.interface';
import type {
  ISpeechRecognition,
  ISpeechRecognitionErrorEvent,
  ISpeechRecognitionEvent,
  IWindowWithSpeechRecognition
} from '@interfaces/external/speech-recognition.interface';

@Component({
  selector: 'app-voice-input',
  templateUrl: './voice-input.component.html',
  styleUrls: ['./voice-input.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CommonModule, MatIcon]
})

export class VoiceInputComponent implements OnInit, OnDestroy {
  private _dropdownDataService = inject(DropdownDataService);
  private logger = inject(LoggerService);
  private _permissionService = inject(PermissionService);
  private _voiceSuggestionService = inject(VoiceSuggestionService);
  private _voicePatternProcessor = inject(VoicePatternProcessorService);

  // Dropdown data (from database + canonical JSON fallback)
  public serviceList: string[] = [];
  public addressList: string[] = [];
  public typeList: string[] = [];
  public placeList: string[] = [];

  // Component state
  public transcript = signal('');
  public parsedResult = signal<IVoiceParseResult | null>(null);
  public recognition: ISpeechRecognition | null = null;
  public recognizing = signal(false);
  private transcriptTimeout: ReturnType<typeof setTimeout> | null = null;
  public suggestionPhrase = signal('');

  // Auto-hide delay (in milliseconds)
  private readonly TRANSCRIPT_AUTO_HIDE_DELAY = 3000;

  public async ngOnInit(): Promise<void> {
    // Load dropdown data (service handles canonical fallback)
    const data = await this._dropdownDataService.getAllDropdownData();
    this.serviceList = data.services;
    this.typeList = data.types;
    this.placeList = data.places;
    this.addressList = data.addresses;
  }

  @Output() public voiceResult = new EventEmitter<IVoiceParseResult>();

  private getRandomItem<T>(array: T[]): T {
    return array[Math.floor(Math.random() * array.length)];
  }

  private getRandomNumber(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  public ngOnDestroy(): void {
    this.cleanup();
  }

  private cleanup(): void {
    if (this.transcriptTimeout) {
      clearTimeout(this.transcriptTimeout);
      this.transcriptTimeout = null;
    }
    if (this.recognition) {
      this.recognition.abort();
      this.recognition = null;
    }
  }

  public async onMicClick(): Promise<void> {
    if (!this.isSpeechRecognitionSupported()) {
      alert('Speech recognition is not supported in this browser. Please try Chrome, Edge, or Safari.');
      return;
    }

    // Verify microphone permission if possible; if explicitly denied, don't proceed
    const micAllowed = await this.hasMicrophonePermission();
    if (!micAllowed) {
      alert('Microphone access is denied. Please enable microphone permissions in your browser.');
      return;
    }

    if (!this.recognition) {
      this.initializeSpeechRecognition();
    }

    if (!this.recognizing()) {
      this.startListening();
    } else {
      this.stopListening();
    }
  }

  // Synchronous check used by template bindings (must be synchronous)
  public isSpeechRecognitionSupported(): boolean {
    return this._permissionService.isSpeechRecognitionSupported() && 
           this._permissionService.getMicrophoneState() !== 'denied';
  }

  // Async permission check for microphone access used when attempting to start listening
  private async hasMicrophonePermission(): Promise<boolean> {
    return this._permissionService.hasMicrophonePermission();
  }

  private initializeSpeechRecognition(): void {
    const win = window as unknown as IWindowWithSpeechRecognition;
    const SpeechRecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    this.recognition = new SpeechRecognitionCtor();
    this.recognition.lang = 'en-US';
    this.recognition.interimResults = false;
    this.recognition.maxAlternatives = 1;

    this.recognition.onresult = (event: ISpeechRecognitionEvent) => this.handleRecognitionResult(event);
    this.recognition.onerror = (event: ISpeechRecognitionErrorEvent) => this.handleRecognitionError(event);
    this.recognition.onend = () => {
      this.recognizing.set(false);
    };
  }

  private handleRecognitionResult(event: ISpeechRecognitionEvent): void {
    const result = event.results[0][0].transcript;
    this.transcript.set(result);
    const parsed = this.parseTranscript(result);
    this.parsedResult.set(parsed);
    this.voiceResult.emit(parsed);
    this.recognizing.set(false);

    // Auto-hide transcript after delay
    this.scheduleTranscriptHide();
  }

  private handleRecognitionError(event: ISpeechRecognitionErrorEvent): void {
    this.logger.error('VoiceInput - Speech recognition error:', event.error);
    
    const errorMessages: Record<string, string> = {
      'no-speech': 'No speech detected. Please try again.',
      'audio-capture': 'No microphone detected. Please check your device settings.',
      'not-allowed': 'Microphone access denied. Please enable microphone permissions.',
      'network': 'Network error. Please check your internet connection.',
    };
    
    const message = errorMessages[event.error] || `Speech recognition error: ${event.error}`;
    alert(message);
    this.recognizing.set(false);
  }

  private startListening(): void {
    if (!this.recognition) return;

    this.transcript.set('');
    this.parsedResult.set(null);
    this.suggestionPhrase.set(this._voiceSuggestionService.getRandomSuggestion(
      this.serviceList,
      this.typeList,
      this.placeList
    ));

    try {
      this.recognition.start();
      this.recognizing.set(true);
    } catch (error) {
      this.logger.error('VoiceInput - Failed to start recognition:', error);
      this.recognizing.set(false);
    }
  }

  private stopListening(): void {
    if (this.recognition) {
      this.recognition.stop();
    }
    this.recognizing.set(false);
    this.suggestionPhrase.set('');
  }

  private scheduleTranscriptHide(): void {
    if (this.transcriptTimeout) {
      clearTimeout(this.transcriptTimeout);
    }
    
    this.transcriptTimeout = setTimeout(() => {
      this.transcript.set('');
      this.parsedResult.set(null);
    }, this.TRANSCRIPT_AUTO_HIDE_DELAY);
  }

  public get micButtonColor(): string {
    return this.recognizing() ? 'bg-error' : 'bg-primary';
  }

  /**
   * Gets the parsed result as an array of key-value pairs for template iteration
   */
  public get parsedResultEntries(): { key: string; value: string }[] {
    if (!this.parsedResult()) return [];
    // Convert camelCase keys to Proper Case with spaces
    const toProperCase = (str: string) =>
      str
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, s => s.toUpperCase())
        .trim();
    return Object.entries(this.parsedResult()!).map(([key, value]) => ({ key: toProperCase(key), value: value || '' }));
  }

  /**
   * Checks if parsed result has any data
   */
  public get hasParsedData(): boolean {
    return this.parsedResultEntries.length > 0;
  }

  /**
   * Parses the recognized speech and returns an object with fields.
   * 
   * Pattern definitions are documented in voice-patterns.config.ts.
   * Processing is delegated to VoicePatternProcessorService which handles
   * pattern matching in priority order: combined patterns → context → individual fields
   * 
   * @param transcript The speech recognition result text
   * @returns Parsed voice input result with extracted fields
   */
  public parseTranscript(transcript: string): IVoiceParseResult {
    return this._voicePatternProcessor.parseTranscript(transcript, {
      serviceList: this.serviceList,
      typeList: this.typeList,
      placeList: this.placeList,
      addressList: this.addressList
    });
  }
}
