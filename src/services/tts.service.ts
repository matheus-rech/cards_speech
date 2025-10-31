import { Injectable, signal, inject } from '@angular/core';
import { GeminiService } from './gemini.service';

@Injectable({
  providedIn: 'root',
})
export class TtsService {
  private geminiService = inject(GeminiService);
  isSpeaking = signal(false);
  private currentAudio: HTMLAudioElement | null = null;

  async speak(text: string): Promise<void> {
    this.stop(); // Stop any currently playing audio

    const trimmedText = text?.trim();
    if (!trimmedText) {
      return;
    }

    this.isSpeaking.set(true);
    try {
      const audioBlob = await this.geminiService.textToSpeech(trimmedText);
      const audioUrl = URL.createObjectURL(audioBlob);
      this.currentAudio = new Audio(audioUrl);
      
      this.currentAudio.onended = () => {
        this.isSpeaking.set(false);
        this.cleanup();
      };
      
      this.currentAudio.onerror = (event) => {
        console.error('HTMLAudioElement.onerror:', event);
        this.isSpeaking.set(false);
        this.cleanup();
      };

      await this.currentAudio.play();
    } catch (error) {
      console.error('Failed to speak text:', error);
      this.isSpeaking.set(false);
    }
  }

  stop(): void {
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.cleanup();
    }
    this.isSpeaking.set(false);
  }

  private cleanup(): void {
    if (this.currentAudio) {
      // Revoke the object URL to free up memory
      URL.revokeObjectURL(this.currentAudio.src);
      this.currentAudio.onended = null;
      this.currentAudio.onerror = null;
      this.currentAudio = null;
    }
  }
}
