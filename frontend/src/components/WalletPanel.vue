<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useWallet } from '../stores/wallet'
import { useAccount } from '../stores/account'
import { useBusiness } from '../stores/business'
import { formatNumber } from '../format'
import { officialApp, signingChain } from '../wallet/provider'
import { network } from '../config/network'

const props = defineProps<{ lang: 'zh' | 'en' }>()
const zh = computed(() => props.lang === 'zh')
const wallet = useWallet()
const account = useAccount()
const business = useBusiness()
const dialog = ref<HTMLDialogElement>()
const displayName = ref('')
const accountLabel = ref('')
const short = (value: string) => value.slice(0, 6) + '…' + value.slice(-4)
const bound = computed(() => wallet.profile?.wallets.some((entry) => entry.address.toLowerCase() === wallet.address?.toLowerCase()))
const state = computed(() => account.snapshot)
const saved = computed(() => business.accounts.find((entry) => entry.address.toLowerCase() === account.address?.toLowerCase()))
watch(saved, (entry) => { accountLabel.value = entry?.label ?? '' })
watch(() => account.address, () => { accountLabel.value = saved.value?.label ?? '' })
const statuses = {
  none: ['未授权', 'Not authorized'],
  pending: ['等待链上确认', 'Awaiting confirmation'],
  active: ['已授权', 'Authorized'],
  unknown: ['状态待确认', 'Check status'],
  remote: ['已授权，当前页面无签名密钥', 'Authorized, signing key unavailable in this tab'],
}
const agentStatus = computed(() => statuses[wallet.agentStatus][zh.value ? 0 : 1])
const agentError = ref('')

function open() {
  displayName.value = wallet.profile?.user.name ?? ''
  dialog.value?.showModal()
}
async function refreshAgent() {
  agentError.value = ''
  try { await wallet.refreshAgent() } catch { agentError.value = zh.value ? '无法读取代理授权状态' : 'Could not load agent status' }
}
function approve() {
  const title = zh.value ? '授权当前页面的代理为该账户签名交易？' : 'Authorize this tab’s agent to sign trades for this account?'
  if (window.confirm(title + '\n' + network + ' · ' + wallet.address)) void wallet.approveAgent()
}
function revoke() {
  const title = zh.value ? '撤销此终端的代理交易权限？' : 'Revoke the terminal agent’s trading permission?'
  if (window.confirm(title + '\n' + network + ' · ' + wallet.address)) void wallet.revokeAgent()
}
onMounted(wallet.hydrate)
</script>

<template>
  <button v-if="state" class="top-equity" @click="open">
    <small>{{ zh ? '权益' : 'Equity' }}</small> {{ formatNumber(state.marginSummary.accountValue, 2) }} USDC
  </button>
  <button class="wallet-trigger" @click="open">{{ wallet.address ? short(wallet.address) : zh ? '连接钱包' : 'Connect wallet' }}</button>
  <dialog ref="dialog" class="wallet-dialog">
    <div class="panel-heading">
      <h2>{{ zh ? '钱包与账户' : 'Wallet and account' }}</h2>
      <form method="dialog"><button class="close" :aria-label="zh ? '关闭' : 'Close'">×</button></form>
    </div>
    <div class="wallet-content">
      <p v-if="wallet.error || agentError" class="wallet-error" role="status">{{ wallet.error || agentError }}</p>
      <p v-if="business.error" class="wallet-error" role="status">{{ business.error }}</p>
      <div v-if="!wallet.address" class="actions">
        <button class="action primary" :disabled="wallet.busy" @click="wallet.connect">{{ zh ? '连接 MetaMask / EVM 钱包' : 'Connect MetaMask / EVM wallet' }}</button>
      </div>
      <template v-else>
        <div class="address">{{ wallet.address }}</div>
        <div class="actions">
          <button v-if="wallet.wrongChain" class="action" :disabled="wallet.busy" @click="wallet.switchChain">{{ zh ? '切换网络' : 'Switch network' }} · {{ signingChain.name }}</button>
          <button class="action" :disabled="wallet.busy" @click="wallet.disconnect">{{ zh ? '断开' : 'Disconnect' }}</button>
          <button v-if="!wallet.profile" class="action primary" :disabled="wallet.busy" @click="wallet.login(false)">{{ zh ? '签名登录' : 'Sign in with wallet' }}</button>
          <button v-if="wallet.profile && !bound" class="action" :disabled="wallet.busy" @click="wallet.login(true)">{{ zh ? '绑定当前钱包' : 'Link current wallet' }}</button>
        </div>
        <div class="wallet-block">
          <h3>{{ zh ? '代理钱包' : 'Agent wallet' }}</h3>
          <p>{{ agentStatus }} <small v-if="wallet.agentAddress" :title="wallet.agentAddress">{{ short(wallet.agentAddress) }}</small></p>
          <p v-if="wallet.agentExpires">{{ new Date(wallet.agentExpires).toLocaleString(props.lang) }}</p>
          <div class="actions">
            <button class="action primary" :disabled="wallet.busy || wallet.wrongChain || wallet.agentStatus === 'active'" @click="approve">{{ zh ? '生成并授权' : 'Generate and authorize' }}</button>
            <button class="action" :disabled="wallet.busy || wallet.wrongChain || wallet.agentStatus === 'none'" @click="revoke">{{ zh ? '撤销授权' : 'Revoke authorization' }}</button>
            <button class="action" :disabled="wallet.busy" @click="refreshAgent">{{ zh ? '刷新' : 'Refresh' }}</button>
          </div>
        </div>
      </template>
      <div v-if="wallet.profile" class="wallet-block">
        <h3>{{ zh ? '个人资料' : 'Profile' }}</h3>
        <form class="actions" @submit.prevent="wallet.rename(displayName)">
          <input v-model="displayName" maxlength="100" :aria-label="zh ? '显示名称' : 'Display name'" :placeholder="zh ? '显示名称' : 'Display name'">
          <button class="action" :disabled="wallet.busy" type="submit">{{ zh ? '保存' : 'Save' }}</button>
          <button class="action" :disabled="wallet.busy" type="button" @click="wallet.logout">{{ zh ? '退出登录' : 'Sign out' }}</button>
        </form>
      </div>
      <div v-if="account.address" class="wallet-block">
        <h3>{{ zh ? '合约账户' : 'Perpetuals account' }}</h3>
        <select :value="account.address.toLowerCase()" :aria-label="zh ? '交易账户' : 'Trading account'" @change="account.selected = ($event.target as HTMLSelectElement).value as `0x${string}`">
          <option v-for="option in account.options" :key="option.address" :value="option.address.toLowerCase()">
            {{ option.label === option.address ? short(option.address) : option.label + ' · ' + short(option.address) }}
          </option>
        </select>
        <p v-if="account.error" class="wallet-error">{{ zh ? '账户数据部分不可用' : 'Some account data is unavailable' }}</p>
        <dl>
          <dt>{{ zh ? '账户权益' : 'Account equity' }}</dt><dd>{{ formatNumber(state?.marginSummary.accountValue) }} USDC</dd>
          <dt>{{ zh ? '全仓权益' : 'Cross margin equity' }}</dt><dd>{{ formatNumber(state?.crossMarginSummary.accountValue) }} USDC</dd>
          <dt>{{ zh ? '已使用保证金' : 'Margin used' }}</dt><dd>{{ formatNumber(state?.marginSummary.totalMarginUsed) }} USDC</dd>
          <dt>{{ zh ? '可提现余额' : 'Withdrawable' }}</dt><dd>{{ formatNumber(state?.withdrawable) }} USDC</dd>
        </dl>
        <template v-if="wallet.profile">
          <form class="actions account-actions" @submit.prevent="account.address && business.saveAccount(account.address, accountLabel)">
            <input v-model="accountLabel" maxlength="100" :aria-label="zh ? '账户标签' : 'Account label'" :placeholder="zh ? '账户标签' : 'Account label'">
            <button class="action" :disabled="business.busy">{{ zh ? '保存账户' : 'Save account' }}</button>
            <button v-if="saved" class="action" type="button" :disabled="business.busy" @click="business.removeAccount(saved.address)">{{ zh ? '移除账户' : 'Remove account' }}</button>
          </form>
          <div v-if="saved" class="actions account-actions">
            <button class="action" :disabled="business.busy" @click="business.fillStats(saved.address, false)">{{ zh ? '查看统计' : 'View stats' }}</button>
            <button class="action" :disabled="business.busy" @click="business.fillStats(saved.address, true)">{{ zh ? '同步最近成交' : 'Sync recent fills' }}</button>
          </div>
          <template v-if="saved && business.statsAddress?.toLowerCase() === saved.address.toLowerCase()">
            <p v-if="business.syncCount !== undefined">{{ zh ? '同步成交数' : 'Fills synced' }} {{ business.syncCount }}</p>
            <dl v-if="business.stats.length">
              <template v-for="row in business.stats" :key="row.coin + ':' + row.feeToken">
                <dt>{{ row.coin }} · {{ row.fillCount }} {{ zh ? '笔' : 'fills' }}</dt><dd>{{ formatNumber(row.fee) }} {{ row.feeToken }} {{ zh ? '手续费' : 'fees' }}</dd>
                <dt>{{ zh ? '已实现盈亏' : 'Realized PnL' }}</dt><dd>{{ formatNumber(row.closedPnl) }}</dd>
              </template>
            </dl>
            <p v-else>{{ zh ? '暂无已同步成交' : 'No synced fills' }}</p>
          </template>
        </template>
      </div>
      <div class="wallet-block actions">
        <a v-if="network === 'testnet'" class="action" :href="officialApp + '/drip'" target="_blank" rel="noopener noreferrer">{{ zh ? '官方测试网水龙头' : 'Official Testnet faucet' }} ↗</a>
        <a class="action" :href="officialApp" target="_blank" rel="noopener noreferrer">{{ zh ? '官方充值和提现' : 'Official deposits and withdrawals' }} ↗</a>
      </div>
    </div>
  </dialog>
</template>
