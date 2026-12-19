# 13 Customer payments and settlement

Deposit queue, payment verification, invoice revisions, refunds and daily cash

Finance, cashier, authorized collector, Finance Manager, Super Admin

Allow cash and InstaPay only. Before conversion associate the deposit with the request and approved offer. On conversion associate the same receipt with the created job. Require reference and proof for InstaPay. Finance checks the actual transaction manually. Warn on duplicates and prevent a second verified credit for the same transaction.

Allocate verified money to specific charges before residual invoice settlement. Match a fee allocation to the invoice line sourced from that component exactly once. Treat a quote deposit as reserved until applied. A reallocation reverses the original before reapplying. Reject over-allocation, negative balances and unintended transfers across linked jobs.

Issue a separate versioned invoice per job. Calculate outstanding from active invoice debits less credits and net applied receipts. Customer may pay in several installments before release. Cashier and authorized agent collections remain pending until Finance verification. Reconcile agent cash daily and record discrepancies separately.

Refund or correction requires two independent approvals. For InstaPay use the verified original account. Cash refund method remains OP-13. Stop duplicate payout on retry. Disputes remain with Finance and cannot silently write off a balance.

Submit the same transaction with different screenshots. Only one receipt becomes verified. Reissue a corrected invoice and check that prior money is neither forgotten nor credited twice.
