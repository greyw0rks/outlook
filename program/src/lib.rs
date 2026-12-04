use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    program_pack::Pack,
    pubkey::{pubkey, Pubkey},
    rent::Rent,
    sysvar::Sysvar,
};
use solana_system_interface::{instruction as system, program as system_program};
use spl_token_interface::{instruction::transfer_checked, state::Account as TokenAccount};

pub const PROGRAM_ID: Pubkey = pubkey!("6qKr2NLNppax423yCcBnoAx918NQBQEAZutRL8w6HxZx");
const DEVNET_USDC: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const PYTH_RECEIVER: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const SOL_USD: [u8; 32] = [
    239, 13, 139, 111, 218, 44, 235, 164, 29, 161, 93, 64, 149, 209, 218, 57, 42, 13, 47, 142, 208,
    198, 199, 188, 15, 76, 250, 200, 194, 128, 181, 109,
];
const PYTH_UPDATE: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];
const MARKET: &[u8; 8] = b"OUTLOOK1";
const POSITION: &[u8; 8] = b"OUTLPOS1";
const MARKET_LEN: usize = 115;
const POSITION_LEN: usize = 24;
const OPEN: u8 = 0;
const YES: u8 = 1;
const NO: u8 = 2;
const VOID: u8 = 3;
const ORACLE_WINDOW: i64 = 60;
const VOID_DELAY: i64 = 86400;
const BPS: u64 = 10_000;
const SCALE: i32 = -8;

entrypoint!(process_instruction);

#[derive(Debug, PartialEq)]
enum Error {
    InvalidMarket = 0,
    InvalidPosition,
    MarketClosed,
    BadAmount,
    BadOracle,
    StillOpen,
    NothingToClaim,
}
impl From<Error> for ProgramError {
    fn from(value: Error) -> Self {
        Self::Custom(value as u32)
    }
}

fn read<const N: usize>(data: &[u8], start: usize) -> Result<[u8; N], ProgramError> {
    data.get(start..start + N)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or(ProgramError::InvalidInstructionData)
}
fn unsigned(data: &[u8], start: usize) -> Result<u64, ProgramError> {
    Ok(u64::from_le_bytes(read(data, start)?))
}
fn signed(data: &[u8], start: usize) -> Result<i64, ProgramError> {
    Ok(i64::from_le_bytes(read(data, start)?))
}
fn require(condition: bool, error: impl Into<ProgramError>) -> ProgramResult {
    if condition {
        Ok(())
    } else {
        Err(error.into())
    }
}
fn signer(account: &AccountInfo) -> ProgramResult {
    require(account.is_signer, ProgramError::MissingRequiredSignature)
}

fn create_pda<'a>(
    payer: &AccountInfo<'a>,
    account: &AccountInfo<'a>,
    system_account: &AccountInfo<'a>,
    len: usize,
    seeds: &[&[u8]],
) -> ProgramResult {
    require(
        system_program::check_id(system_account.key)
            && system_program::check_id(account.owner)
            && account.data_is_empty(),
        ProgramError::InvalidAccountData,
    )?;
    let minimum = Rent::get()?.minimum_balance(len);
    if account.lamports() == 0 {
        return invoke_signed(
            &system::create_account(payer.key, account.key, minimum, len as u64, &PROGRAM_ID),
            &[payer.clone(), account.clone(), system_account.clone()],
            &[seeds],
        );
    }
    let top_up = minimum.saturating_sub(account.lamports());
    if top_up != 0 {
        invoke(
            &system::transfer(payer.key, account.key, top_up),
            &[payer.clone(), account.clone(), system_account.clone()],
        )?;
    }
    invoke_signed(
        &system::allocate(account.key, len as u64),
        &[account.clone(), system_account.clone()],
        &[seeds],
    )?;
    invoke_signed(
        &system::assign(account.key, &PROGRAM_ID),
        &[account.clone(), system_account.clone()],
        &[seeds],
    )
}

fn read_market<'a>(account: &'a AccountInfo<'_>) -> Result<std::cell::Ref<'a, [u8]>, ProgramError> {
    require(
        account.owner == &PROGRAM_ID && account.data_len() == MARKET_LEN,
        Error::InvalidMarket,
    )?;
    let state = account.try_borrow_data()?;
    require(&state[..8] == MARKET, Error::InvalidMarket)?;
    Ok(std::cell::Ref::map(state, |bytes| &bytes[..]))
}

fn validate_mint(mint: &AccountInfo, token: &AccountInfo) -> ProgramResult {
    require(
        spl_token_interface::check_id(token.key)
            && mint.key == &DEVNET_USDC
            && mint.owner == token.key,
        ProgramError::IncorrectProgramId,
    )
}
fn validate_token(account: &AccountInfo, owner: &Pubkey) -> ProgramResult {
    require(
        spl_token_interface::check_id(account.owner),
        ProgramError::IllegalOwner,
    )?;
    let token = TokenAccount::unpack(&account.try_borrow_data()?)?;
    require(
        token.owner == *owner && token.mint == DEVNET_USDC,
        ProgramError::InvalidAccountData,
    )
}

fn init(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [payer, market, vault, system_account] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    signer(payer)?;
    require(data.len() == 26, ProgramError::InvalidInstructionData)?;
    let nonce = read::<8>(data, 0)?;
    let threshold = signed(data, 8)?;
    let close = signed(data, 16)?;
    let bps = u16::from_le_bytes(read(data, 24)?);
    let now = Clock::get()?.unix_timestamp;
    require(
        threshold > 0
            && close > now
            && close <= now + 31 * VOID_DELAY
            && bps > 0
            && bps < BPS as u16,
        Error::InvalidMarket,
    )?;
    let (address, bump) =
        Pubkey::find_program_address(&[b"market", payer.key.as_ref(), &nonce], &PROGRAM_ID);
    require(market.key == &address, ProgramError::InvalidSeeds)?;
    validate_token(vault, market.key)?;
    create_pda(
        payer,
        market,
        system_account,
        MARKET_LEN,
        &[b"market", payer.key.as_ref(), &nonce, &[bump]],
    )?;
    let mut state = market.try_borrow_mut_data()?;
    state[..8].copy_from_slice(MARKET);
    state[8..40].copy_from_slice(vault.key.as_ref());
    state[40..48].copy_from_slice(&threshold.to_le_bytes());
    state[48..56].copy_from_slice(&close.to_le_bytes());
    state[56..58].copy_from_slice(&bps.to_le_bytes());
    state[75..107].copy_from_slice(payer.key.as_ref());
    state[107..115].copy_from_slice(&nonce);
    Ok(())
}

fn position_address(market: &Pubkey, user: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"position", market.as_ref(), user.as_ref()], &PROGRAM_ID)
}
fn position<'a>(
    payer: &AccountInfo<'a>,
    market: &AccountInfo<'a>,
    account: &AccountInfo<'a>,
    user: &AccountInfo<'a>,
    system_account: &AccountInfo<'a>,
) -> ProgramResult {
    let (address, bump) = position_address(market.key, user.key);
    require(account.key == &address, Error::InvalidPosition)?;
    if account.owner == &PROGRAM_ID {
        return require(
            account.data_len() == POSITION_LEN && &account.try_borrow_data()?[..8] == POSITION,
            Error::InvalidPosition,
        );
    }
    create_pda(
        payer,
        account,
        system_account,
        POSITION_LEN,
        &[b"position", market.key.as_ref(), user.key.as_ref(), &[bump]],
    )?;
    account.try_borrow_mut_data()?[..8].copy_from_slice(POSITION);
    Ok(())
}
fn move_tokens<'a>(
    from: &AccountInfo<'a>,
    mint: &AccountInfo<'a>,
    to: &AccountInfo<'a>,
    authority: &AccountInfo<'a>,
    token: &AccountInfo<'a>,
    amount: u64,
    seeds: &[&[&[u8]]],
) -> ProgramResult {
    let instruction = transfer_checked(
        token.key,
        from.key,
        mint.key,
        to.key,
        authority.key,
        &[],
        amount,
        6,
    )?;
    invoke_signed(
        &instruction,
        &[
            from.clone(),
            mint.clone(),
            to.clone(),
            authority.clone(),
            token.clone(),
        ],
        seeds,
    )
}
fn split(amount: u64, bps: u16) -> Result<(u64, u64), ProgramError> {
    require(
        amount > 0 && amount % BPS == 0 && (1..BPS as u16).contains(&bps),
        Error::BadAmount,
    )?;
    let yes = (amount / BPS) * u64::from(bps);
    Ok((yes, amount - yes))
}
fn increase(account: &AccountInfo, offset: usize, shares: u64) -> ProgramResult {
    let mut data = account.try_borrow_mut_data()?;
    let total = unsigned(&data, offset)?
        .checked_add(shares)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    data[offset..offset + 8].copy_from_slice(&total.to_le_bytes());
    Ok(())
}

fn open_pair(accounts: &[AccountInfo], amount: u64) -> ProgramResult {
    let [market, vault, yes, no, yes_token, no_token, yes_position, no_position, mint, token, system_account] =
        accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    signer(yes)?;
    signer(no)?;
    require(yes.key != no.key, Error::InvalidPosition)?;
    validate_mint(mint, token)?;
    let state = read_market(market)?;
    require(vault.key.as_ref() == &state[8..40], Error::InvalidMarket)?;
    require(
        state[58] == OPEN && Clock::get()?.unix_timestamp < signed(&state, 48)?,
        Error::MarketClosed,
    )?;
    let (yes_cost, no_cost) = split(amount, u16::from_le_bytes(read(&state, 56)?))?;
    drop(state);
    validate_token(vault, market.key)?;
    validate_token(yes_token, yes.key)?;
    validate_token(no_token, no.key)?;
    position(yes, market, yes_position, yes, system_account)?;
    position(yes, market, no_position, no, system_account)?;
    move_tokens(yes_token, mint, vault, yes, token, yes_cost, &[])?;
    move_tokens(no_token, mint, vault, no, token, no_cost, &[])?;
    increase(yes_position, 8, amount)?;
    increase(no_position, 16, amount)
}

fn oracle_price(data: &[u8], close: i64, now: i64) -> Result<(i64, i64), ProgramError> {
    // Pyth PriceUpdateV2 full-verification layout.
    require(
        data.len() >= 133 && data[..8] == PYTH_UPDATE && data[40] == 1 && data[41..73] == SOL_USD,
        Error::BadOracle,
    )?;
    let price = signed(data, 73)?;
    let confidence = unsigned(data, 81)?;
    let exponent = i32::from_le_bytes(read(data, 89)?);
    let published = signed(data, 93)?;
    let previous = signed(data, 101)?;
    require(
        exponent == SCALE && price > 0 && confidence <= price as u64 / 100,
        Error::BadOracle,
    )?;
    require(
        previous < close
            && published >= close
            && published <= close + ORACLE_WINDOW
            && published <= now,
        Error::BadOracle,
    )?;
    Ok((price, published))
}

fn resolve(accounts: &[AccountInfo], void: bool) -> ProgramResult {
    let market = accounts.first().ok_or(ProgramError::NotEnoughAccountKeys)?;
    let state = read_market(market)?;
    require(state[58] == OPEN, Error::MarketClosed)?;
    let close = signed(&state, 48)?;
    let threshold = signed(&state, 40)?;
    let now = Clock::get()?.unix_timestamp;
    drop(state);
    let (result, price, published) = if void {
        require(now >= close + VOID_DELAY, Error::StillOpen)?;
        (VOID, 0, 0)
    } else {
        require(now >= close && now < close + VOID_DELAY, Error::StillOpen)?;
        let oracle = accounts.get(1).ok_or(ProgramError::NotEnoughAccountKeys)?;
        require(oracle.owner == &PYTH_RECEIVER, Error::BadOracle)?;
        let (price, published) = oracle_price(&oracle.try_borrow_data()?, close, now)?;
        (if price > threshold { YES } else { NO }, price, published)
    };
    let mut state = market.try_borrow_mut_data()?;
    state[58] = result;
    state[59..67].copy_from_slice(&price.to_le_bytes());
    state[67..75].copy_from_slice(&published.to_le_bytes());
    Ok(())
}

fn refund(yes: u64, no: u64, bps: u16) -> Result<u64, ProgramError> {
    let yes_paid = if yes == 0 { 0 } else { split(yes, bps)?.0 };
    let no_paid = if no == 0 { 0 } else { split(no, bps)?.1 };
    yes_paid
        .checked_add(no_paid)
        .ok_or(ProgramError::ArithmeticOverflow)
}
fn claim(accounts: &[AccountInfo]) -> ProgramResult {
    let [market, vault, owner, destination, position_account, mint, token] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    signer(owner)?;
    validate_mint(mint, token)?;
    let state = read_market(market)?;
    require(vault.key.as_ref() == &state[8..40], Error::InvalidMarket)?;
    validate_token(vault, market.key)?;
    validate_token(destination, owner.key)?;
    require(
        position_account.key == &position_address(market.key, owner.key).0
            && position_account.owner == &PROGRAM_ID
            && position_account.data_len() == POSITION_LEN,
        Error::InvalidPosition,
    )?;
    let mut holdings = position_account.try_borrow_mut_data()?;
    require(&holdings[..8] == POSITION, Error::InvalidPosition)?;
    let yes = unsigned(&holdings, 8)?;
    let no = unsigned(&holdings, 16)?;
    let quote = u16::from_le_bytes(read(&state, 56)?);
    let amount = match state[58] {
        YES => yes,
        NO => no,
        VOID => refund(yes, no, quote)?,
        _ => return Err(Error::StillOpen.into()),
    };
    require(amount > 0, Error::NothingToClaim)?;
    let creator = read::<32>(&state, 75)?;
    let nonce = read::<8>(&state, 107)?;
    let (_, bump) = Pubkey::find_program_address(&[b"market", &creator, &nonce], &PROGRAM_ID);
    drop(state);
    holdings[8..24].fill(0);
    drop(holdings);
    move_tokens(
        vault,
        mint,
        destination,
        market,
        token,
        amount,
        &[&[b"market", &creator, &nonce, &[bump]]],
    )
}

pub fn process_instruction(
    program: &Pubkey,
    accounts: &[AccountInfo],
    instruction: &[u8],
) -> ProgramResult {
    require(program == &PROGRAM_ID, ProgramError::IncorrectProgramId)?;
    match instruction.split_first() {
        Some((0, data)) => init(accounts, data),
        Some((1, data)) if data.len() == 8 => open_pair(accounts, unsigned(data, 0)?),
        Some((2, [])) => resolve(accounts, false),
        Some((3, [])) => resolve(accounts, true),
        Some((4, [])) => claim(accounts),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paired_shares_are_fully_collateralized_and_void_refunds_every_unit() {
        assert_eq!(split(1_000_000, 6800), Ok((680_000, 320_000)));
        assert_eq!(refund(1_000_000, 0, 6800), Ok(680_000));
        assert_eq!(refund(0, 1_000_000, 6800), Ok(320_000));
        assert_eq!(refund(1_000_000, 1_000_000, 6800), Ok(1_000_000));
        assert!(split(1_000_001, 6800).is_err());
    }

    #[test]
    fn settlement_requires_the_first_fully_verified_update_and_valid_confidence() {
        let mut data = [0; 133];
        data[..8].copy_from_slice(&PYTH_UPDATE);
        data[40] = 1;
        data[41..73].copy_from_slice(&SOL_USD);
        data[73..81].copy_from_slice(&15_000_000_001_i64.to_le_bytes());
        data[81..89].copy_from_slice(&1000_u64.to_le_bytes());
        data[89..93].copy_from_slice(&(-8_i32).to_le_bytes());
        data[93..101].copy_from_slice(&101_i64.to_le_bytes());
        data[101..109].copy_from_slice(&99_i64.to_le_bytes());
        assert_eq!(oracle_price(&data, 100, 102), Ok((15_000_000_001, 101)));
        assert!(oracle_price(&data, 101, 100).is_err());
        assert!(oracle_price(&data, 99, 102).is_err());
        data[40] = 0;
        assert!(oracle_price(&data, 100, 102).is_err());
    }
}
