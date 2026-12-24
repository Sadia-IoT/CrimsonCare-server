import type { Request, Response } from "express";
import { answerDonationQuestion } from "../services/chatbot.service";
import { asRecord, requiredString } from "../utils/validation";

export async function askChatbot(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  const question = requiredString(body, "question", { max: 1000 });
  const answer = await answerDonationQuestion(question);
  response.status(200).json({ success: true, data: { answer } });
}
