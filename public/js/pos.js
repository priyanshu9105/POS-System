(() => {
    const state = {
        products: [],
        filteredProducts: [],
        categories: [],
        activeCategory: 'All',
        searchQuery: '',
        highlightedIndex: -1,
        cart: [], // [{ product_id, sku, name, unit_price, quantity, max_stock }]
        selectedCartProductId: null,
        discountAmount: 0,
        taxRate: 0.08,
        paymentMethod: 'CASH',
        cashTendered: '',
        isSubmitting: false,
    };

    const el = {
        searchInput: document.getElementById('product-search'),
        clearSearchBtn: document.getElementById('clear-search-btn'),
        categoryPills: document.getElementById('category-pills'),
        catalogCountLabel: document.getElementById('catalog-count-label'),
        productGrid: document.getElementById('product-grid'),
        navLowStockBadge: document.getElementById('nav-low-stock-badge'),

        cartItemCount: document.getElementById('cart-item-count'),
        clearCartBtn: document.getElementById('clear-cart-btn'),
        cartItems: document.getElementById('cart-items'),
        discountInput: document.getElementById('discount-input'),
        taxRateSelect: document.getElementById('tax-rate-select'),
        summarySubtotal: document.getElementById('summary-subtotal'),
        summaryDiscount: document.getElementById('summary-discount'),
        summaryTaxLabel: document.getElementById('summary-tax-label'),
        summaryTax: document.getElementById('summary-tax'),
        summaryGrandTotal: document.getElementById('summary-grand-total'),

        paymentMethods: document.getElementById('payment-methods'),
        cashTenderBox: document.getElementById('cash-tender-box'),
        cashTenderedInput: document.getElementById('cash-tendered-input'),
        changeDuePill: document.getElementById('change-due-pill'),

        openCheckoutBtn: document.getElementById('open-checkout-btn'),
        quickCompleteBtn: document.getElementById('quick-complete-btn'),

        checkoutModal: document.getElementById('checkout-modal'),
        modalItemCount: document.getElementById('modal-item-count'),
        modalSubtotal: document.getElementById('modal-subtotal'),
        modalDiscount: document.getElementById('modal-discount'),
        modalTax: document.getElementById('modal-tax'),
        modalGrandTotal: document.getElementById('modal-grand-total'),
        modalPaymentMethods: document.getElementById('modal-payment-methods'),
        modalCashSection: document.getElementById('modal-cash-section'),
        modalCashInput: document.getElementById('modal-cash-input'),
        modalChangeDisplay: document.getElementById('modal-change-display'),
        confirmPayBtn: document.getElementById('confirm-pay-btn'),
        confirmPayPrintBtn: document.getElementById('confirm-pay-print-btn'),

        receiptModal: document.getElementById('receipt-modal'),
        thermalReceipt: document.getElementById('thermal-receipt'),
        printReceiptBtn: document.getElementById('print-receipt-btn'),
        toastContainer: document.getElementById('toast-container'),
    };

    function round2(value) {
        return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
    }

    function formatMoney(value) {
        return `$${round2(value).toFixed(2)}`;
    }

    function escapeHtml(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        el.toastContainer.appendChild(toast);
        setTimeout(() => {
            toast.remove();
        }, 3600);
    }

    function calculateTotals() {
        const subtotal = round2(
            state.cart.reduce((sum, item) => sum + item.unit_price * item.quantity, 0)
        );
        const requestedDiscount = Math.max(0, Number(state.discountAmount) || 0);
        const discount = round2(Math.min(requestedDiscount, subtotal));
        const taxable = round2(subtotal - discount);
        const tax = round2(taxable * state.taxRate);
        const grandTotal = round2(taxable + tax);
        const itemCount = state.cart.reduce((sum, item) => sum + item.quantity, 0);

        const tenderedValue =
            state.paymentMethod === 'CASH'
                ? state.cashTendered === ''
                    ? 0
                    : Math.max(0, Number(state.cashTendered) || 0)
                : grandTotal;

        const changeDue =
            state.paymentMethod === 'CASH' ? round2(tenderedValue - grandTotal) : 0;

        return {
            subtotal,
            discount,
            tax,
            grandTotal,
            itemCount,
            tenderedValue: round2(tenderedValue),
            changeDue,
        };
    }

    function updateLowStockBadge(summary) {
        if (!summary) return;
        const count = Number(summary.low_stock_count || 0);
        el.navLowStockBadge.textContent = count;
        el.navLowStockBadge.classList.toggle('is-zero', count === 0);
    }

    async function loadProducts() {
        try {
            const response = await fetch('/api/products');
            if (!response.ok) throw new Error('Failed to load product catalog.');
            const data = await response.json();
            state.products = data.products || [];
            state.categories = ['All', ...(data.categories || [])];
            updateLowStockBadge(data.summary);

            // Sync max_stock for any items currently in cart
            const byId = new Map(state.products.map((p) => [p.id, p]));
            state.cart = state.cart
                .map((item) => {
                    const fresh = byId.get(item.product_id);
                    if (!fresh || fresh.stock_quantity === 0) return null;
                    return {
                        ...item,
                        unit_price: fresh.price,
                        max_stock: fresh.stock_quantity,
                        quantity: Math.min(item.quantity, fresh.stock_quantity),
                    };
                })
                .filter(Boolean);

            renderCategoryPills();
            applyProductFilter();
            renderCart();
        } catch (err) {
            showToast(err.message || 'Unable to fetch products.', 'error');
        }
    }

    function renderCategoryPills() {
        el.categoryPills.innerHTML = state.categories
            .map((category) => {
                const active = category === state.activeCategory ? 'active' : '';
                return `<button type="button" class="pill ${active}" data-category="${escapeHtml(
                    category
                )}">${escapeHtml(category)}</button>`;
            })
            .join('');
    }

    function applyProductFilter() {
        const q = state.searchQuery.trim().toLowerCase();
        el.clearSearchBtn.hidden = q.length === 0;

        state.filteredProducts = state.products.filter((product) => {
            const matchesCategory =
                state.activeCategory === 'All' || product.category === state.activeCategory;
            if (!matchesCategory) return false;
            if (!q) return true;
            return (
                product.name.toLowerCase().includes(q) ||
                product.sku.toLowerCase().includes(q) ||
                product.category.toLowerCase().includes(q)
            );
        });

        if (state.filteredProducts.length === 0) {
            state.highlightedIndex = -1;
        } else if (state.highlightedIndex >= state.filteredProducts.length) {
            state.highlightedIndex = 0;
        } else if (q && state.highlightedIndex < 0) {
            state.highlightedIndex = 0;
        }

        renderProductGrid();
    }

    function getStockBadge(product) {
        if (product.stock_quantity <= 0) {
            return { cls: 'out-stock', label: 'Out of Stock' };
        }
        if (product.stock_quantity <= product.low_stock_threshold) {
            return { cls: 'low-stock', label: `Low: ${product.stock_quantity}` };
        }
        return { cls: 'in-stock', label: `${product.stock_quantity} in stock` };
    }

    function renderProductGrid() {
        const list = state.filteredProducts;
        el.catalogCountLabel.textContent = `${list.length} product${list.length === 1 ? '' : 's'} shown`;

        if (list.length === 0) {
            el.productGrid.innerHTML = `
                <div style="grid-column: 1 / -1; text-align:center; padding: 40px 16px; color: var(--text-muted);">
                    No products match your search or category filter.
                </div>
            `;
            return;
        }

        el.productGrid.innerHTML = list
            .map((product, index) => {
                const badge = getStockBadge(product);
                const isOut = product.stock_quantity <= 0;
                const isHighlighted = index === state.highlightedIndex;
                const classes = [
                    'product-card',
                    isOut ? 'is-out' : '',
                    isHighlighted ? 'is-highlighted' : '',
                ]
                    .filter(Boolean)
                    .join(' ');

                return `
                    <button
                        type="button"
                        class="${classes}"
                        data-product-id="${product.id}"
                        data-index="${index}"
                        role="listitem"
                        aria-label="${escapeHtml(product.name)} ${formatMoney(product.price)}"
                    >
                        <div class="product-card-top">
                            <span class="sku-tag">${escapeHtml(product.sku)}</span>
                            <span class="category-tag">${escapeHtml(product.category)}</span>
                        </div>
                        <div class="product-name">${escapeHtml(product.name)}</div>
                        <div class="product-card-bottom">
                            <span class="product-price">${formatMoney(product.price)}</span>
                            <span class="stock-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
                        </div>
                    </button>
                `;
            })
            .join('');

        if (state.highlightedIndex >= 0) {
            const activeCard = el.productGrid.querySelector(
                `[data-index="${state.highlightedIndex}"]`
            );
            activeCard?.scrollIntoView({ block: 'nearest' });
        }
    }

    function addToCart(productId) {
        const product = state.products.find((p) => p.id === productId);
        if (!product) return;

        if (product.stock_quantity <= 0) {
            showToast(`${product.name} is out of stock.`, 'warning');
            return;
        }

        const existing = state.cart.find((item) => item.product_id === productId);
        if (existing) {
            if (existing.quantity >= product.stock_quantity) {
                showToast(
                    `Only ${product.stock_quantity} unit(s) of ${product.name} available in stock.`,
                    'warning'
                );
                return;
            }
            existing.quantity += 1;
        } else {
            state.cart.push({
                product_id: product.id,
                sku: product.sku,
                name: product.name,
                unit_price: product.price,
                quantity: 1,
                max_stock: product.stock_quantity,
            });
        }

        state.selectedCartProductId = productId;
        renderCart();
    }

    function updateCartQuantity(productId, delta) {
        const item = state.cart.find((c) => c.product_id === productId);
        if (!item) return;

        const nextQty = item.quantity + delta;
        if (nextQty <= 0) {
            removeFromCart(productId);
            return;
        }

        if (nextQty > item.max_stock) {
            showToast(
                `Cannot exceed available stock (${item.max_stock}) for ${item.name}.`,
                'warning'
            );
            return;
        }

        item.quantity = nextQty;
        state.selectedCartProductId = productId;
        renderCart();
    }

    function removeFromCart(productId) {
        const index = state.cart.findIndex((c) => c.product_id === productId);
        if (index === -1) return;
        state.cart.splice(index, 1);

        if (state.selectedCartProductId === productId) {
            const fallback = state.cart[index] || state.cart[index - 1] || null;
            state.selectedCartProductId = fallback ? fallback.product_id : null;
        }
        renderCart();
    }

    function clearCart() {
        state.cart = [];
        state.selectedCartProductId = null;
        state.discountAmount = 0;
        state.cashTendered = '';
        el.discountInput.value = '0.00';
        el.cashTenderedInput.value = '';
        renderCart();
    }

    function renderCart() {
        const totals = calculateTotals();
        const hasItems = state.cart.length > 0;

        el.cartItemCount.textContent = `${totals.itemCount} item${totals.itemCount === 1 ? '' : 's'}`;
        el.clearCartBtn.disabled = !hasItems;
        el.openCheckoutBtn.disabled = !hasItems || state.isSubmitting;
        el.quickCompleteBtn.disabled = !hasItems || state.isSubmitting;

        if (!hasItems) {
            el.cartItems.innerHTML = `
                <div class="cart-empty">
                    <strong>Cart is empty</strong>
                    <span>Select a product or press <span class="kbd">F2</span> to scan an SKU.</span>
                </div>
            `;
        } else {
            el.cartItems.innerHTML = state.cart
                .map((item) => {
                    const selected =
                        item.product_id === state.selectedCartProductId ? 'is-selected' : '';
                    const lineTotal = round2(item.unit_price * item.quantity);
                    return `
                        <div class="cart-row ${selected}" data-cart-id="${item.product_id}" role="listitem">
                            <div class="cart-row-info">
                                <div class="cart-row-name">${escapeHtml(item.name)}</div>
                                <div class="cart-row-meta">${escapeHtml(item.sku)} &middot; ${formatMoney(
                        item.unit_price
                    )} each (max ${item.max_stock})</div>
                            </div>
                            <div class="qty-stepper">
                                <button type="button" class="qty-btn" data-action="dec" data-id="${
                                    item.product_id
                                }" aria-label="Decrease quantity">&minus;</button>
                                <span class="qty-value">${item.quantity}</span>
                                <button type="button" class="qty-btn" data-action="inc" data-id="${
                                    item.product_id
                                }" ${
                        item.quantity >= item.max_stock ? 'disabled' : ''
                    } aria-label="Increase quantity">+</button>
                            </div>
                            <div class="cart-row-total">${formatMoney(lineTotal)}</div>
                            <button type="button" class="cart-remove-btn" data-action="remove" data-id="${
                                item.product_id
                            }" title="Remove item">&times;</button>
                        </div>
                    `;
                })
                .join('');
        }

        el.summarySubtotal.textContent = formatMoney(totals.subtotal);
        el.summaryDiscount.textContent = `-${formatMoney(totals.discount)}`;
        el.summaryTaxLabel.textContent = `Tax (${Math.round(state.taxRate * 100)}%)`;
        el.summaryTax.textContent = formatMoney(totals.tax);
        el.summaryGrandTotal.textContent = formatMoney(totals.grandTotal);

        syncPaymentUI(totals);
    }

    function syncPaymentUI(totals = calculateTotals()) {
        const isCash = state.paymentMethod === 'CASH';
        el.cashTenderBox.style.display = isCash ? 'flex' : 'none';
        el.modalCashSection.style.display = isCash ? 'flex' : 'none';

        for (const group of [el.paymentMethods, el.modalPaymentMethods]) {
            group.querySelectorAll('.pay-method-btn').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.method === state.paymentMethod);
            });
        }

        if (isCash) {
            const hasInput = state.cashTendered !== '';
            if (!hasInput && state.cart.length === 0) {
                el.changeDuePill.textContent = 'Change: $0.00';
                el.changeDuePill.classList.remove('is-short');
            } else if (totals.changeDue < 0) {
                el.changeDuePill.textContent = `Short: ${formatMoney(Math.abs(totals.changeDue))}`;
                el.changeDuePill.classList.add('is-short');
            } else {
                el.changeDuePill.textContent = `Change: ${formatMoney(totals.changeDue)}`;
                el.changeDuePill.classList.remove('is-short');
            }
        }

        if (el.checkoutModal.classList.contains('is-open')) {
            el.modalItemCount.textContent = totals.itemCount;
            el.modalSubtotal.textContent = formatMoney(totals.subtotal);
            el.modalDiscount.textContent = `-${formatMoney(totals.discount)}`;
            el.modalTax.textContent = formatMoney(totals.tax);
            el.modalGrandTotal.textContent = formatMoney(totals.grandTotal);
            if (isCash) {
                el.modalChangeDisplay.textContent =
                    totals.changeDue < 0
                        ? `Short by ${formatMoney(Math.abs(totals.changeDue))}`
                        : `Change Due: ${formatMoney(totals.changeDue)}`;
                el.modalChangeDisplay.classList.toggle('is-short', totals.changeDue < 0);
            }
        }
    }

    function setPaymentMethod(method) {
        state.paymentMethod = method;
        syncPaymentUI();
    }

    function openCheckoutModal() {
        if (state.cart.length === 0) {
            showToast('Add at least one item to the cart first.', 'warning');
            return;
        }
        const totals = calculateTotals();
        if (state.paymentMethod === 'CASH' && state.cashTendered === '') {
            state.cashTendered = totals.grandTotal.toFixed(2);
            el.cashTenderedInput.value = state.cashTendered;
        }
        el.modalCashInput.value = state.cashTendered;
        el.checkoutModal.classList.add('is-open');
        syncPaymentUI();
        if (state.paymentMethod === 'CASH') {
            el.modalCashInput.focus();
            el.modalCashInput.select();
        }
    }

    function closeModal(modalId) {
        document.getElementById(modalId)?.classList.remove('is-open');
    }

    function closeAllModals() {
        closeModal('checkout-modal');
        closeModal('receipt-modal');
    }

    function renderReceipt(order, items, taxRate) {
        const dateStr = new Date(`${order.created_at.replace(' ', 'T')}Z`).toLocaleString();
        const itemRows = items
            .map(
                (item) => `
                <tr>
                    <td>
                        <div>${escapeHtml(item.product_name)}</div>
                        <div style="font-size:10px;">${escapeHtml(item.sku)} &times; ${
                    item.quantity
                } @ ${formatMoney(item.unit_price)}</div>
                    </td>
                    <td class="num">${formatMoney(item.line_total)}</td>
                </tr>
            `
            )
            .join('');

        el.thermalReceipt.innerHTML = `
            <div class="receipt-center">
                <div class="receipt-store-name">SWIFTPOS RETAIL</div>
                <div>420 Market Street, Suite 100</div>
                <div>Tel: (555) 234-5678</div>
            </div>
            <hr class="receipt-divider" />
            <div class="receipt-meta-row">
                <span>Receipt:</span>
                <strong>${escapeHtml(order.receipt_number)}</strong>
            </div>
            <div class="receipt-meta-row">
                <span>Date:</span>
                <span>${escapeHtml(dateStr)}</span>
            </div>
            <div class="receipt-meta-row">
                <span>Payment:</span>
                <span>${escapeHtml(order.payment_method)}</span>
            </div>
            <hr class="receipt-divider" />
            <table class="receipt-items-table">
                <thead>
                    <tr>
                        <th>Item</th>
                        <th class="num">Total</th>
                    </tr>
                </thead>
                <tbody>${itemRows}</tbody>
            </table>
            <hr class="receipt-divider" />
            <div class="receipt-total-row">
                <span>Subtotal</span>
                <span>${formatMoney(order.subtotal)}</span>
            </div>
            <div class="receipt-total-row">
                <span>Discount</span>
                <span>-${formatMoney(order.discount_amount)}</span>
            </div>
            <div class="receipt-total-row">
                <span>Tax (${Math.round((taxRate ?? state.taxRate) * 100)}%)</span>
                <span>${formatMoney(order.tax_amount)}</span>
            </div>
            <div class="receipt-total-row receipt-grand">
                <span>GRAND TOTAL</span>
                <span>${formatMoney(order.grand_total)}</span>
            </div>
            <hr class="receipt-divider" />
            <div class="receipt-total-row">
                <span>Tendered (${escapeHtml(order.payment_method)})</span>
                <span>${formatMoney(order.amount_tendered)}</span>
            </div>
            <div class="receipt-total-row">
                <span>Change Due</span>
                <span>${formatMoney(order.change_due)}</span>
            </div>
            <div class="receipt-barcode" aria-hidden="true"></div>
            <div class="receipt-center" style="margin-top:6px;">
                <div>${escapeHtml(order.receipt_number)}</div>
                <div>Thank you for shopping with us!</div>
            </div>
        `;
    }

    async function completeSale(shouldPrint = false) {
        if (state.isSubmitting) return;
        if (state.cart.length === 0) {
            showToast('Cart is empty.', 'warning');
            return;
        }

        const totals = calculateTotals();
        if (state.paymentMethod === 'CASH') {
            if (state.cashTendered === '') {
                state.cashTendered = totals.grandTotal.toFixed(2);
                el.cashTenderedInput.value = state.cashTendered;
            }
            const refreshed = calculateTotals();
            if (refreshed.tenderedValue + 0.001 < refreshed.grandTotal) {
                showToast(
                    `Cash tendered (${formatMoney(
                        refreshed.tenderedValue
                    )}) is less than Grand Total (${formatMoney(refreshed.grandTotal)}).`,
                    'error'
                );
                return;
            }
        }

        const latestTotals = calculateTotals();
        state.isSubmitting = true;
        renderCart();

        try {
            const response = await fetch('/api/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    items: state.cart.map((item) => ({
                        product_id: item.product_id,
                        quantity: item.quantity,
                    })),
                    discount_amount: latestTotals.discount,
                    tax_rate: state.taxRate,
                    payment_method: state.paymentMethod,
                    amount_tendered: latestTotals.tenderedValue,
                }),
            });

            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || 'Checkout failed.');
            }

            closeModal('checkout-modal');
            renderReceipt(data.order, data.items, data.tax_rate);
            el.receiptModal.classList.add('is-open');
            clearCart();
            await loadProducts();
            showToast(`Sale completed: ${data.order.receipt_number}`, 'success');

            if (shouldPrint) {
                setTimeout(() => {
                    window.print();
                }, 150);
            }
        } catch (err) {
            showToast(err.message || 'Transaction error.', 'error');
            await loadProducts();
        } finally {
            state.isSubmitting = false;
            renderCart();
        }
    }

    // ----------------------------------------------------------------------
    // Event Listeners
    // ----------------------------------------------------------------------
    el.searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        state.highlightedIndex = state.searchQuery.trim() ? 0 : -1;
        applyProductFilter();
    });

    el.clearSearchBtn.addEventListener('click', () => {
        state.searchQuery = '';
        state.highlightedIndex = -1;
        el.searchInput.value = '';
        applyProductFilter();
        el.searchInput.focus();
    });

    el.categoryPills.addEventListener('click', (e) => {
        const pill = e.target.closest('.pill');
        if (!pill) return;
        state.activeCategory = pill.dataset.category;
        state.highlightedIndex = -1;
        renderCategoryPills();
        applyProductFilter();
    });

    el.productGrid.addEventListener('click', (e) => {
        const card = e.target.closest('.product-card');
        if (!card) return;
        const productId = Number(card.dataset.productId);
        state.highlightedIndex = Number(card.dataset.index);
        addToCart(productId);
        renderProductGrid();
    });

    el.cartItems.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('[data-action]');
        if (actionBtn) {
            e.stopPropagation();
            const id = Number(actionBtn.dataset.id);
            const action = actionBtn.dataset.action;
            if (action === 'inc') updateCartQuantity(id, 1);
            else if (action === 'dec') updateCartQuantity(id, -1);
            else if (action === 'remove') removeFromCart(id);
            return;
        }

        const row = e.target.closest('.cart-row');
        if (row) {
            state.selectedCartProductId = Number(row.dataset.cartId);
            renderCart();
        }
    });

    el.clearCartBtn.addEventListener('click', clearCart);

    el.discountInput.addEventListener('input', (e) => {
        state.discountAmount = Math.max(0, Number(e.target.value) || 0);
        renderCart();
    });

    el.taxRateSelect.addEventListener('change', (e) => {
        state.taxRate = Number(e.target.value) || 0;
        renderCart();
    });

    el.paymentMethods.addEventListener('click', (e) => {
        const btn = e.target.closest('.pay-method-btn');
        if (btn) setPaymentMethod(btn.dataset.method);
    });

    el.modalPaymentMethods.addEventListener('click', (e) => {
        const btn = e.target.closest('.pay-method-btn');
        if (btn) setPaymentMethod(btn.dataset.method);
    });

    el.cashTenderedInput.addEventListener('input', (e) => {
        state.cashTendered = e.target.value;
        el.modalCashInput.value = e.target.value;
        syncPaymentUI();
    });

    el.modalCashInput.addEventListener('input', (e) => {
        state.cashTendered = e.target.value;
        el.cashTenderedInput.value = e.target.value;
        syncPaymentUI();
    });

    el.cashTenderBox.addEventListener('click', (e) => {
        const chip = e.target.closest('.chip-btn');
        if (!chip) return;
        const totals = calculateTotals();
        const val = chip.dataset.cash === 'exact' ? totals.grandTotal : Number(chip.dataset.cash);
        state.cashTendered = val.toFixed(2);
        el.cashTenderedInput.value = state.cashTendered;
        el.modalCashInput.value = state.cashTendered;
        syncPaymentUI();
    });

    el.openCheckoutBtn.addEventListener('click', openCheckoutModal);
    el.quickCompleteBtn.addEventListener('click', () => completeSale(true));
    el.confirmPayBtn.addEventListener('click', () => completeSale(false));
    el.confirmPayPrintBtn.addEventListener('click', () => completeSale(true));
    el.printReceiptBtn.addEventListener('click', () => window.print());

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    [el.checkoutModal, el.receiptModal].forEach((modal) => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.classList.remove('is-open');
        });
    });

    // ----------------------------------------------------------------------
    // Cashier Speed Mode Keyboard Shortcuts
    // ----------------------------------------------------------------------
    document.addEventListener('keydown', (e) => {
        const activeTag = document.activeElement?.tagName;
        const isTypingInInput =
            activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
        const isSearchFocused = document.activeElement === el.searchInput;
        const checkoutOpen = el.checkoutModal.classList.contains('is-open');
        const receiptOpen = el.receiptModal.classList.contains('is-open');
        const anyModalOpen = checkoutOpen || receiptOpen;

        if (e.key === 'Escape') {
            e.preventDefault();
            if (anyModalOpen) {
                closeAllModals();
            } else if (state.searchQuery) {
                state.searchQuery = '';
                state.highlightedIndex = -1;
                el.searchInput.value = '';
                applyProductFilter();
            } else {
                document.activeElement?.blur();
            }
            return;
        }

        if (e.key === 'F2' || (e.key === '/' && !isTypingInInput && !anyModalOpen)) {
            e.preventDefault();
            if (anyModalOpen) closeAllModals();
            el.searchInput.focus();
            el.searchInput.select();
            return;
        }

        if (e.key === 'F8' && !receiptOpen) {
            e.preventDefault();
            openCheckoutModal();
            return;
        }

        if (e.key === 'F9' && !receiptOpen) {
            e.preventDefault();
            completeSale(true);
            return;
        }

        if (anyModalOpen) return;

        // ArrowUp / ArrowDown + Enter in product search results
        if (isSearchFocused || !isTypingInInput) {
            if (e.key === 'ArrowDown' && state.filteredProducts.length > 0) {
                e.preventDefault();
                state.highlightedIndex =
                    state.highlightedIndex < state.filteredProducts.length - 1
                        ? state.highlightedIndex + 1
                        : 0;
                renderProductGrid();
                return;
            }

            if (e.key === 'ArrowUp' && state.filteredProducts.length > 0) {
                e.preventDefault();
                state.highlightedIndex =
                    state.highlightedIndex > 0
                        ? state.highlightedIndex - 1
                        : state.filteredProducts.length - 1;
                renderProductGrid();
                return;
            }

            if (e.key === 'Enter' && isSearchFocused && state.filteredProducts.length > 0) {
                e.preventDefault();
                const q = state.searchQuery.trim().toLowerCase();
                const exactSku = state.filteredProducts.find(
                    (p) => p.sku.toLowerCase() === q
                );
                const target =
                    exactSku ||
                    state.filteredProducts[Math.max(0, state.highlightedIndex)];
                if (target) {
                    addToCart(target.id);
                    if (exactSku) {
                        state.searchQuery = '';
                        state.highlightedIndex = -1;
                        el.searchInput.value = '';
                        applyProductFilter();
                    }
                }
                return;
            }
        }

        // Cart quantity & delete shortcuts when not typing in an input field
        if (!isTypingInInput && state.selectedCartProductId !== null) {
            if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                updateCartQuantity(state.selectedCartProductId, 1);
                return;
            }
            if (e.key === '-' || e.key === '_') {
                e.preventDefault();
                updateCartQuantity(state.selectedCartProductId, -1);
                return;
            }
            if (e.key === 'Delete') {
                e.preventDefault();
                removeFromCart(state.selectedCartProductId);
            }
        }
    });

    // Initial load
    loadProducts();
})();
