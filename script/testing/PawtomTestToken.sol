// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";

/// @title PawtomTestToken
/// @notice Testnet-only ERC-20 for trying Pawtom pools: the owner mints any amount (liquidity, stress tests) and
///         anyone can claim a fixed faucet amount once per cooldown (a frontend faucet button).
/// @dev Not for production: there is no supply cap.
contract PawtomTestToken is ERC20 {
    address public immutable owner;
    uint256 public immutable faucetAmount;
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    mapping(address => uint256) public lastClaim;

    error NotOwner();
    error FaucetCooldown(uint256 availableAt);

    event FaucetClaim(address indexed to, uint256 amount);

    constructor(string memory name_, string memory symbol_, uint8 decimals_, uint256 faucetAmount_, address owner_)
        ERC20(name_, symbol_, decimals_)
    {
        if (owner_ == address(0)) revert NotOwner();
        owner = owner_;
        faucetAmount = faucetAmount_;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        _mint(to, amount);
    }

    /// @notice Sends `faucetAmount` to the caller, at most once per FAUCET_COOLDOWN.
    function faucet() external {
        uint256 last = lastClaim[msg.sender];
        if (last != 0 && block.timestamp < last + FAUCET_COOLDOWN) revert FaucetCooldown(last + FAUCET_COOLDOWN);
        lastClaim[msg.sender] = block.timestamp;
        _mint(msg.sender, faucetAmount);
        emit FaucetClaim(msg.sender, faucetAmount);
    }
}
