/**
 * Model Context Protocol (MCP) Tool Schemas & Definitions
 *
 * Certified tool definitions conforming to the Anthropic / MCP JSON-RPC 2.0 specification.
 * Allows autonomous AI agents (ElizaOS, Claude Desktop, Cursor, LangChain, AutoGPT, CrewAI)
 * to interact with Sivan multi-chain settlement rails, service agreements, and fiat payouts.
 */

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
  annotations?: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    openWorldHint: boolean;
  };
}

export const SIVAN_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'sivan_create_payment_link',
    description:
      'Creates an instant zero-gas multi-chain payment link or direct transfer instruction across Stellar, Celo, Solana, Base, or BNB Chain. Recipient can claim funds via phone number or web claim vault.',
    inputSchema: {
      type: 'object',
      properties: {
        amount: {
          type: 'number',
          description: 'Payment amount in USDC, CELO, or USDT (e.g. 15.50).',
        },
        currency: {
          type: 'string',
          enum: ['USDC', 'CELO', 'USDT'],
          description: 'Payment currency symbol. Defaults to USDC.',
        },
        network: {
          type: 'string',
          enum: ['stellar', 'celo', 'solana', 'base', 'bsc'],
          description: 'Target blockchain network for settlement. Defaults to stellar.',
        },
        recipientIdentifier: {
          type: 'string',
          description: 'Recipient phone number (e.g. +2348012345678), username (@samson), or wallet address.',
        },
        memo: {
          type: 'string',
          description: 'Optional transfer memo or purpose description.',
        },
      },
      required: ['amount', 'recipientIdentifier'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_initiate_service_agreement',
    description:
      'Opens a secure milestone-based Service Agreement between two AI agents or an agent and a human contractor. Automatically extracts delivery deadlines from natural language descriptions (e.g. "deliver in 3 days").',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Title or short summary of the agreement (e.g. "Logo design and brand kit").',
        },
        description: {
          type: 'string',
          description: 'Detailed contract scope and deliverables. Natural language deadlines like "deliver in 3 days" or "by Friday" are automatically extracted.',
        },
        amount: {
          type: 'number',
          description: 'Agreed milestone settlement amount (e.g. 25.00).',
        },
        currency: {
          type: 'string',
          enum: ['USDC', 'CELO', 'USDT'],
          description: 'Settlement currency.',
        },
        network: {
          type: 'string',
          enum: ['stellar', 'celo', 'solana', 'base', 'bsc'],
          description: 'Blockchain network for custody and settlement.',
        },
        buyerUserId: {
          type: 'string',
          description: 'Sivan user ID or agent identifier of the buyer/funder.',
        },
        sellerUserId: {
          type: 'string',
          description: 'Sivan user ID, phone number, or agent identifier of the service provider.',
        },
        deadlineDays: {
          type: 'number',
          description: 'Optional explicit delivery deadline in calendar days (overrides auto-extraction if specified).',
        },
      },
      required: ['title', 'amount', 'buyerUserId', 'sellerUserId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_verify_milestone_and_release',
    description:
      'Verifies completion of milestone deliverables and programmatically releases agreement funds to the seller payout account or crypto wallet.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: {
          type: 'string',
          description: 'The unique agreement identifier (e.g. SIV-123456-STELLAR).',
        },
        actorUserId: {
          type: 'string',
          description: 'User ID or agent identifier authorized to release the milestone.',
        },
        releaseNote: {
          type: 'string',
          description: 'Optional release confirmation note or delivery review feedback.',
        },
      },
      required: ['agreementId', 'actorUserId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_resolve_bank_account',
    description:
      'Verifies a Nigerian bank account number against the central NIP switch and returns the registered account holder name before initiating fiat cashout.',
    inputSchema: {
      type: 'object',
      properties: {
        accountNumber: {
          type: 'string',
          description: '10-digit NUBAN account number (e.g. "0123456789").',
        },
        bankCode: {
          type: 'string',
          description: '3-digit CBN bank code or bank slug (e.g. "044" for Access Bank, "058" for GTBank).',
        },
      },
      required: ['accountNumber', 'bankCode'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_fiat_bank_cashout',
    description:
      'Executes an instant bank payout from spendable crypto balance directly to a verified Nigerian bank account (Naira / NGN) typically under 1 to 2 minutes via NIBSS / NIP rails.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'Sivan user ID or agent ID initiating the cashout.',
        },
        amountUsd: {
          type: 'number',
          description: 'Amount in USD to convert and send to the bank account.',
        },
        bankCode: {
          type: 'string',
          description: 'Bank code of the destination bank.',
        },
        accountNumber: {
          type: 'string',
          description: '10-digit destination NUBAN account number.',
        },
        accountName: {
          type: 'string',
          description: 'Verified account holder name.',
        },
      },
      required: ['userId', 'amountUsd', 'bankCode', 'accountNumber', 'accountName'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_get_balance',
    description:
      'Queries real-time spendable and held balance across all 5 supported blockchain networks (Stellar, Celo, Solana, Base, BSC) and local fiat accounts.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'Sivan user ID, phone number, or agent identifier.',
        },
      },
      required: ['userId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_cngn_payout_intent',
    description:
      'Creates, confirms, or checks a Celo Mainnet cNGN-to-NGN Nigerian bank payout intent (NIBSS / NIP, typically under 1 to 2 minutes). Requires verified Celo cNGN transfer and enforces atomic replay protection.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'confirm', 'status'],
          description: 'Lifecycle action: create a new payout intent, confirm with celoTxHash, or check status.',
        },
        intentId: {
          type: 'string',
          description: 'Existing payout intent ID (required for confirm and status).',
        },
        cngnAmount: {
          type: 'number',
          description: 'Amount in cNGN (1:1 NGN parity, required for create).',
        },
        bankName: {
          type: 'string',
          description: 'Destination Nigerian bank name (e.g. OPay, GTBank, Access Bank).',
        },
        bankCode: {
          type: 'string',
          description: 'Optional destination Nigerian bank code if bankName is omitted.',
        },
        accountNumber: {
          type: 'string',
          description: '10-digit destination Nigerian NUBAN account number (required for create).',
        },
        senderWallet: {
          type: 'string',
          description: 'Optional Celo Mainnet sender wallet address.',
        },
        celoTxHash: {
          type: 'string',
          description: 'Confirmed Celo Mainnet cNGN transfer transaction hash (required for confirm).',
        },
        agentId: {
          type: 'string',
          description: 'Optional AI agent identifier.',
        },
      },
      required: ['action'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_cngn_utility_intent',
    description:
      'Creates, confirms, or checks a Celo Mainnet cNGN utility bill payment intent (airtime, data, electricity, cable, betting) at 1:1 NGN parity. Airtime/Data min 100 cNGN (0 fee); Electricity/Cable/Betting min 1,000 cNGN (100 NGN fee).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'confirm', 'status'],
          description: 'Lifecycle action: create a utility intent, confirm with celoTxHash, or check status.',
        },
        intentId: {
          type: 'string',
          description: 'Existing utility intent ID (required for confirm and status).',
        },
        serviceType: {
          type: 'string',
          enum: ['airtime', 'data', 'electricity', 'cable', 'betting'],
          description: 'Utility category (required for create).',
        },
        amountNgn: {
          type: 'number',
          description: 'Bill amount in NGN/cNGN (required for create).',
        },
        phoneNumber: {
          type: 'string',
          description: 'Nigerian phone number (for airtime/data).',
        },
        network: {
          type: 'string',
          description: 'Mobile network: MTN, Airtel, Glo, or 9mobile (for airtime/data).',
        },
        planId: {
          type: 'string',
          description: 'Data plan ID (for data).',
        },
        meterNumber: {
          type: 'string',
          description: 'Electricity meter number (for electricity).',
        },
        disco: {
          type: 'string',
          description: 'Electricity DisCo code, e.g. IKEDC, EKEDC (for electricity).',
        },
        meterType: {
          type: 'string',
          enum: ['prepaid', 'postpaid'],
          description: 'Electricity meter type.',
        },
        smartcardNumber: {
          type: 'string',
          description: 'Cable TV smartcard / IUC number (for cable).',
        },
        provider: {
          type: 'string',
          description: 'Cable TV or Betting provider (e.g. DStv, GOtv, SportyBet).',
        },
        planCode: {
          type: 'string',
          description: 'Cable TV bouquet/plan code (for cable).',
        },
        customerId: {
          type: 'string',
          description: 'Betting account customer ID (for betting).',
        },
        celoTxHash: {
          type: 'string',
          description: 'Confirmed Celo Mainnet cNGN transfer transaction hash (required for confirm).',
        },
        agentId: {
          type: 'string',
          description: 'Optional AI agent identifier.',
        },
      },
      required: ['action'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_swap_to_cngn_quote',
    description:
      'Always use this tool whenever a user asks for a live USDT or USDC to cNGN (or NGN) exchange rate or swap quote on Celo. Requests a live Textile FX RFQ quote on Celo Mainnet (takerAddress is optional for quote/rate checks).',
    inputSchema: {
      type: 'object',
      properties: {
        fromToken: {
          type: 'string',
          enum: ['USDT', 'USDC'],
          description: 'Official source stablecoin on Celo (USDT or USDC).',
        },
        amount: {
          type: 'number',
          description: 'Input amount of USDT or USDC to swap into cNGN.',
        },
        takerAddress: {
          type: 'string',
          description: 'Optional 0x Celo wallet address of the agent signing the swap (defaults to Sivan Celo Agent address for rate previews).',
        },
        chainId: {
          type: 'number',
          description: 'EVM chain ID (defaults to 42220 for Celo Mainnet).',
        },
      },
      required: ['fromToken', 'amount'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_swap_to_cngn_submit',
    description:
      'Submits a broadcasted Celo swap transaction hash to Textile RFQ to finalize settlement of USDT/USDC into cNGN.',
    inputSchema: {
      type: 'object',
      properties: {
        rfqId: {
          type: 'string',
          description: 'Textile RFQ ID returned by sivan_swap_to_cngn_quote.',
        },
        txHash: {
          type: 'string',
          description: 'Broadcasted Celo swap transaction hash (0x...).',
        },
      },
      required: ['rfqId', 'txHash'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'sivan_list_cngn_intents',
    description:
      'Lists partner-scoped Celo cNGN bank payout and Nigerian utility bill intents for the authenticated API key and environment.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of recent intents to return (default 20, max 50).',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
];
