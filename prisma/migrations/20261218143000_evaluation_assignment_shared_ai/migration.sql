-- Phase 1: enum value only (must commit before UPDATE / unique index use it).

ALTER TYPE "AiStudioConversationPurpose" ADD VALUE IF NOT EXISTS 'EVALUATION_ASSIGNMENT_SHARED_AI';