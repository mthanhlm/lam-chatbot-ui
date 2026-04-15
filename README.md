<a href="https://chatbot.ai-sdk.dev/demo">
  <img alt="Chatbot" src="app/(chat)/opengraph-image.png">
  <h1 align="center">Chatbot</h1>
</a>

<p align="center">
    Chatbot (formerly AI Chatbot) is a free, open-source template built with Next.js and the AI SDK that helps you quickly build powerful chatbot applications.
</p>

<p align="center">
  <a href="https://chatbot.ai-sdk.dev/docs"><strong>Read Docs</strong></a> ·
  <a href="#features"><strong>Features</strong></a> ·
  <a href="#model-providers"><strong>Model Providers</strong></a> ·
  <a href="#running-locally"><strong>Running locally</strong></a>
</p>
<br/>

## Features

- [Next.js](https://nextjs.org) App Router
  - Advanced routing for seamless navigation and performance
  - React Server Components (RSCs) and Server Actions for server-side rendering and increased performance
- [AI SDK](https://ai-sdk.dev/docs/introduction)
  - Unified API for generating text, structured objects, and tool calls with LLMs
  - Hooks for building dynamic chat and generative user interfaces
  - Supports Anthropic and other model providers via native API
- [shadcn/ui](https://ui.shadcn.com)
  - Styling with [Tailwind CSS](https://tailwindcss.com)
  - Component primitives from [Radix UI](https://radix-ui.com) for accessibility and flexibility
- Data Persistence
  - PostgreSQL for saving chat history and user data
  - Local file storage in `public/uploads` for uploaded images
- [Auth.js](https://authjs.dev)
  - Simple and secure authentication

## Model Providers

This template uses MiniMax via an Anthropic-compatible API connection. Configure your endpoint and API key in `.env.local`:

```
ANTHROPIC_API_KEY=your_key_here
ANTHROPIC_BASE_URL=https://api.minimax.io/anthropic  # china mainland: https://api.minimaxi.com/anthropic
```

Models are configured in `lib/ai/models.ts`. You can also switch to other LLM providers like [OpenAI](https://openai.com), [Google](https://ai.google.dev), and [more](https://ai-sdk.dev/providers/ai-sdk-providers) with minimal code changes.

## Running locally

### 1. Start infrastructure

```bash
docker compose up -d  # starts postgres and redis
```

### 2. Configure environment

Copy `.env.example` to `.env.local` and fill in your `AUTH_SECRET` and `ANTHROPIC_API_KEY`.

### 3. Run migrations and start

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

Or run everything in one command:

```bash
pnpm local:boot
```

To stop local services:

```bash
pnpm local:down
```

Your app should now be running on [localhost:3000](http://localhost:3000).

> Note: Do not commit your `.env` file—it contains secrets that expose your accounts.
