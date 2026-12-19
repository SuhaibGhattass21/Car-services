# 10 Pricing, quotation and OTP

Pricing workspace, quotation versions, publication and authorization history

Technical, Procurement, Finance, Super Admin, Operations, owner

Technical supplies scope and labor. Procurement obtains nonbinding availability and cost. Once managers approve the inputs, Finance calculates eligible basis B, fixed contribution F, decimal rate R and minimum M. The company fee is max(M, F + R × B). Never include that fee in its own basis. Preserve the selected policy, source line costs and selling prices.

Reconcile the target fee against embedded markup and disclosed fees. Count each contribution once. Calculate line total as quantity times selling price plus separately charged fee less allocated discount. Sum line totals for the published total, including only approved applicable taxes. Discount requires Super Admin approval. Currency is EGP. The rounding and allocation policy requires OP-04.

Operations publishes the approved itemization with diagnostic evidence, brands, condition, provider warranty and expiry. Bind OTP to owner, quotation ID, revision and content digest. Validate active revision and expiry at commit, consume proof once and record acceptance atomically. A login or dispatch OTP is insufficient.

Invalidate pending versions after scope, availability or price changes. An increase needs new customer approval. A reduction needs approved internal revision history. An expired or rejected quote stops affected work. Preserve already authorized independent scope.

Replace revision 2 with revision 3 while the customer reads revision 2. The old code fails. Verify that the customer quote has no cost, margin, supplier agreement or private workshop feedback.
