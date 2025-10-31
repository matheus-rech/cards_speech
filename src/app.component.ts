import { Component, ChangeDetectionStrategy, signal, inject, effect, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GeminiService, AiModelType, Source } from './services/gemini.service';
import { TtsService } from './services/tts.service';
import { ChatComponent } from './chat/chat.component';
import { ReviewComponent } from './review/review.component';
import { QuizComponent } from './quiz/quiz.component';

export interface Flashcard {
  id: number;
  question: string;
  questionImage?: string; // base64 image data url
  questionVideo?: string; // base64 video data url
  answer: string;
  reasoning: string;
  sources?: Source[];
}

type EditableColumn = 'question' | 'answer' | 'reasoning';
type StudyMode = 'editor' | 'review' | 'quiz';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ChatComponent, ReviewComponent, QuizComponent],
})
export class AppComponent {
  private geminiService = inject(GeminiService);
  private ttsService = inject(TtsService);

  flashcards = signal<Flashcard[]>([
    { id: 1, question: 'What is the capital of France?', answer: 'Paris', reasoning: 'Paris is the most populous city and the historical and cultural heart of France.' },
    { id: 2, question: 'Explain the theory of relativity.', answer: 'E=mc^2', reasoning: 'It describes the relationship between mass and energy, formulated by Albert Einstein.' }
  ]);
  
  editingCell = signal<{ cardId: number; column: EditableColumn } | null>(null);
  isLoading = signal<{ [key: string]: boolean }>({});
  isRecording = signal<boolean>(false);
  showChat = signal<boolean>(false);

  showSummaryModal = signal(false);
  deckSummary = signal('');
  isSummarizing = signal(false);
  
  studyMode = signal<StudyMode>('editor');

  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];

  constructor() {
    effect(() => {
      const currentEditingCell = this.editingCell();
      if (currentEditingCell) {
        // Untracked is important to avoid infinite loop
        untracked(() => {
          setTimeout(() => {
            const inputElement = document.querySelector<HTMLInputElement>(`#input-${currentEditingCell.cardId}-${currentEditingCell.column}`);
            inputElement?.focus();
            inputElement?.select();
          }, 0);
        });
      }
    });
  }
  
  setStudyMode(mode: StudyMode): void {
    this.studyMode.set(mode);
  }

  addCard(): void {
    const newCard: Flashcard = {
      id: Date.now(),
      question: 'New Question',
      answer: 'New Answer',
      reasoning: 'New Reasoning',
    };
    this.flashcards.update(cards => [...cards, newCard]);
  }

  deleteCard(id: number): void {
    this.flashcards.update(cards => cards.filter(card => card.id !== id));
  }

  selectCell(cardId: number, column: EditableColumn): void {
    this.editingCell.set({ cardId, column });
  }

  stopEditing(): void {
    this.editingCell.set(null);
  }

  updateCardContent(event: Event, cardId: number, column: EditableColumn): void {
    const target = event.target as HTMLInputElement;
    this.flashcards.update(cards =>
      cards.map(card =>
        card.id === cardId ? { ...card, [column]: target.value } : card
      )
    );
  }
  
  async toggleRecording(cardId: number, column: EditableColumn): Promise<void> {
    if (this.isRecording()) {
      this.stopRecording();
    } else {
      await this.startRecording(cardId, column);
    }
  }

  private async startRecording(cardId: number, column: EditableColumn): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert('Your browser does not support audio recording.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.isRecording.set(true);
      this.mediaRecorder = new MediaRecorder(stream);
      this.audioChunks = [];
      this.mediaRecorder.ondataavailable = event => this.audioChunks.push(event.data);
      
      this.mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
        this.transcribeAudio(audioBlob, cardId, column);
        this.isRecording.set(false);
        this.mediaRecorder = null;
      };
      
      this.mediaRecorder.start();
    } catch (err) {
      console.error('Error accessing microphone:', err);
      alert('Could not access microphone. Please check permissions.');
    }
  }

  private stopRecording(): void {
    this.mediaRecorder?.stop();
  }

  async transcribeAudio(audioBlob: Blob, cardId: number, column: EditableColumn): Promise<void> {
    const loadingKey = `transcribe-${cardId}-${column}`;
    this.isLoading.update(l => ({ ...l, [loadingKey]: true }));
    try {
      const transcribedText = await this.geminiService.transcribeAudio(audioBlob);
      this.flashcards.update(cards =>
        cards.map(card =>
          card.id === cardId ? { ...card, [column]: (card[column] + ' ' + transcribedText).trim() } : card
        )
      );
    } catch (error) {
      console.error('Transcription failed:', error);
      alert('Failed to transcribe audio.');
    } finally {
      this.isLoading.update(l => ({ ...l, [loadingKey]: false }));
    }
  }

  speak(text: string, cardId: number, column: EditableColumn): void {
    this.ttsService.speak(text);
  }

  async generateReasoning(cardId: number, useSearch: boolean): Promise<void> {
    const card = this.flashcards().find(c => c.id === cardId);
    if (!card) return;

    const prompt = `Given the question "${card.question}" and the answer "${card.answer}", provide a concise and clear reasoning or explanation for why the answer is correct.`;
    const loadingKey = `reasoning-${cardId}`;
    this.isLoading.update(l => ({ ...l, [loadingKey]: true }));
    try {
      if (useSearch) {
        const result = await this.geminiService.generateContentWithGoogleSearch(prompt);
        this.flashcards.update(cards =>
          cards.map(c =>
            c.id === cardId ? { ...c, reasoning: result.text, sources: result.sources } : c
          )
        );
      } else {
        const reasoning = await this.geminiService.generateContent(prompt, 'pro');
        this.flashcards.update(cards =>
          cards.map(c =>
            c.id === cardId ? { ...c, reasoning, sources: [] } : c
          )
        );
      }
    } catch (error) {
      console.error('Failed to generate reasoning:', error);
      alert('AI failed to generate reasoning.');
    } finally {
      this.isLoading.update(l => ({ ...l, [loadingKey]: false }));
    }
  }

  async summarizeDeck(): Promise<void> {
    this.isSummarizing.set(true);
    const allCardsContent = this.flashcards()
      .map(card => `Q: ${card.question}\nA: ${card.answer}`)
      .join('\n\n---\n\n');
    
    const prompt = `Please provide a concise summary of the key concepts from the following set of flashcards:\n\n${allCardsContent}`;

    try {
      const summary = await this.geminiService.generateContent(prompt, 'pro');
      this.deckSummary.set(summary);
      this.showSummaryModal.set(true);
    } catch (error) {
      console.error('Failed to summarize deck:', error);
      alert('AI failed to generate a summary.');
    } finally {
      this.isSummarizing.set(false);
    }
  }

  triggerImageUpload(cardId: number): void {
    document.getElementById(`image-upload-${cardId}`)?.click();
  }

  async handleImageUpload(event: Event, cardId: number): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const loadingKey = `image-${cardId}`;

    this.isLoading.update(l => ({ ...l, [loadingKey]: true }));
    try {
      const base64Image = await this.geminiService.fileToBase64(file);
      this.flashcards.update(cards =>
        cards.map(c =>
          c.id === cardId ? { ...c, questionImage: base64Image, questionVideo: undefined } : c
        )
      );
      
      const prompt = "Describe this image in the context of a study flashcard. What is the key subject?";
      const analysis = await this.geminiService.analyzeImage(base64Image, prompt);

      this.flashcards.update(cards =>
        cards.map(c =>
          c.id === cardId ? { ...c, question: analysis } : c
        )
      );

    } catch (error) {
      console.error('Image analysis failed:', error);
      alert('Failed to process and analyze the image.');
    } finally {
      this.isLoading.update(l => ({ ...l, [loadingKey]: false }));
      input.value = ''; // Reset input
    }
  }

  triggerVideoUpload(cardId: number): void {
    document.getElementById(`video-upload-${cardId}`)?.click();
  }

  async handleVideoUpload(event: Event, cardId: number): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const MAX_VIDEO_SIZE_MB = 10;
    if (file.size > MAX_VIDEO_SIZE_MB * 1024 * 1024) {
      alert(`Video file is too large. Please select a file smaller than ${MAX_VIDEO_SIZE_MB}MB.`);
      input.value = '';
      return;
    }
    
    const loadingKey = `video-${cardId}`;
    this.isLoading.update(l => ({ ...l, [loadingKey]: true }));

    try {
      const base64Video = await this.geminiService.fileToBase64(file);
      this.flashcards.update(cards =>
        cards.map(c =>
          c.id === cardId ? { ...c, questionVideo: base64Video, questionImage: undefined } : c
        )
      );

      const prompt = "Summarize the key information from this video for a study flashcard.";
      const analysis = await this.geminiService.analyzeVideo(base64Video, file.type, prompt);

      this.flashcards.update(cards =>
        cards.map(c =>
          c.id === cardId ? { ...c, question: analysis } : c
        )
      );
    } catch (error) {
      console.error('Video analysis failed:', error);
      alert('Failed to process and analyze the video.');
    } finally {
      this.isLoading.update(l => ({ ...l, [loadingKey]: false }));
      input.value = '';
    }
  }

  toggleChat(): void {
    this.showChat.update(value => !value);
  }
}