import { Component, ChangeDetectionStrategy, signal, inject, output, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GeminiService } from '../services/gemini.service';
import { TtsService } from '../services/tts.service';

interface Message {
  author: 'user' | 'ai';
  content: string;
}

@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  imports: [CommonModule],
})
export class ChatComponent {
  closeChat = output<void>();

  private geminiService = inject(GeminiService);
  private ttsService = inject(TtsService);

  messages = signal<Message[]>([
    { author: 'ai', content: 'Hello! I am your AI Study Tutor. How can I help you study today? Press and hold the microphone to talk.' }
  ]);
  isRecording = signal(false);
  isLoading = signal(false);

  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  
  constructor() {
    // Scroll to bottom when new message is added
    effect(() => {
        this.messages(); // depend on messages
        setTimeout(() => {
            const chatHistory = document.querySelector('.chat-history');
            if (chatHistory) {
                chatHistory.scrollTop = chatHistory.scrollHeight;
            }
        }, 0);
    });
  }

  public async startRecording(): Promise<void> {
    if (this.isRecording() || this.isLoading()) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      alert('Your browser does not support audio recording.');
      return;
    }
    try {
      this.ttsService.stop(); // Allow user to interrupt AI speech
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.isRecording.set(true);
      this.mediaRecorder = new MediaRecorder(stream);
      this.audioChunks = [];
      this.mediaRecorder.ondataavailable = event => this.audioChunks.push(event.data);
      
      this.mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
        this.isRecording.set(false);
        this.mediaRecorder = null;
        if (audioBlob.size > 100) { // Small size check to avoid empty recordings
            this.handleAudio(audioBlob);
        }
      };
      
      this.mediaRecorder.start();
    } catch (err) {
      console.error('Error accessing microphone:', err);
      this.isRecording.set(false);
      alert('Could not access microphone. Please check permissions.');
    }
  }

  public stopRecording(): void {
    if (!this.isRecording()) return;
    this.mediaRecorder?.stop();
  }

  private async handleAudio(audioBlob: Blob): Promise<void> {
    this.isLoading.set(true);
    try {
      const transcribedText = await this.geminiService.transcribeAudio(audioBlob);
      if (!transcribedText.trim()) {
        this.isLoading.set(false);
        return;
      }
      
      this.messages.update(m => [...m, { author: 'user', content: transcribedText }]);
      
      this.messages.update(m => [...m, { author: 'ai', content: '' }]); // Placeholder for AI response
      
      await this.geminiService.sendMessageStream(
        transcribedText,
        (chunk) => {
          this.messages.update(m => {
            const lastMessage = m[m.length - 1];
            if (lastMessage.author === 'ai') {
              lastMessage.content += chunk;
            }
            return [...m];
          });
        },
        (fullResponse) => {
          this.ttsService.speak(fullResponse);
        }
      );
    } catch (error) {
      console.error('Chat failed:', error);
      this.messages.update(m => {
          const lastMessage = m[m.length - 1];
          if (lastMessage?.author === 'ai') {
              lastMessage.content = 'Sorry, I encountered an error. Please try again.';
          } else {
            m.push({ author: 'ai', content: 'Sorry, I encountered an error. Please try again.'});
          }
          return [...m];
      });
    } finally {
      this.isLoading.set(false);
    }
  }
}
