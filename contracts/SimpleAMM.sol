//SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
/*
状态:
token: IERC20
reserveEth, reserveToken
totalLiquidity
liquidityOf(address => uint256)
feeBps = 30
事件:
LiquidityAdded(sender, ethIn, tokenIn, liquidityMinted)
LiquidityRemoved(sender, ethOut, tokenOut, liquidityBurned)
Swapped(sender, isEthToToken, amountIn, amountOut, newReserveEth, newReserveToken)
只读函数:
getReserves()
quote(amountIn, isEthToToken)
getAmountOut(amountIn, isEthToToken)
交互函数:
addLiquidity(payable)
removeLiquidity(liquidity)
swapExactETHForTokens(minOut, deadline) payable
swapExactTokensForETH(amountIn, minOut, deadline)
安全/约束（注释说明）:
使用 nonReentrant
swap 需校验 minOut 与 deadline
添加流动性二次注入需按比例
手续费输入侧收取: feeBps=30（0.3%）
*/
contract SimpleAMM is ReentrancyGuard {
	using SafeERC20 for IERC20;

	// 状态变量
	IERC20 public immutable token;
	uint256 public reserveEth;
	uint256 public reserveToken;
	uint256 public totalLiquidity;
	mapping(address => uint256) public liquidityOf;
	uint256 public constant feeBps = 30; // 0.3%

	// 事件
	event LiquidityAdded(address indexed sender, uint256 ethIn, uint256 tokenIn, uint256 liquidityMinted);
	event LiquidityRemoved(address indexed sender, uint256 ethOut, uint256 tokenOut, uint256 liquidityBurned);
	event Swapped(
		address indexed sender,
		bool isEthToToken,
		uint256 amountIn,
		uint256 amountOut,
		uint256 newReserveEth,
		uint256 newReserveToken
	);

	// 构造函数
	constructor(IERC20 _token) {
		require(address(_token) != address(0), "TOKEN_ZERO");
		token = _token;
	}

	// 只读函数（占位，可先直接返回/或稍后实现）
	function getReserves() external view returns (uint256 ethReserve, uint256 tokenReserve) {
		return (reserveEth, reserveToken);
	}

	function quote(uint256 amountIn, bool isEthToToken) public view returns (uint256) {
        //改为返回 0，让前端更友好？
        if(amountIn == 0)return 0;
        uint256 reserveIn = isEthToToken ? reserveEth : reserveToken;
        uint256 reserveOut = isEthToToken ? reserveToken : reserveEth;
        if(reserveIn == 0 || reserveOut == 0){
            return 0;
        }
        require(reserveIn > 0 && reserveOut > 0, "NO_LIQ");
        uint256 amountOut = amountIn * reserveOut / reserveIn;
        return amountOut;
	}
    //价格查询
    function getPriceTokenPerEth() public view returns(uint256){
        require(reserveEth>0,"no price");
        return reserveToken*1e18/reserveEth;
    }
    
    function getPriceEthPerToken() public view returns(uint256){
        require(reserveToken>0,"no price");
        return reserveEth*1e18/reserveToken;
    }
    //流动性查询
    function getUserLiquidity(address user)public view returns(uint256){
        return liquidityOf[user];
    }
    function getUserShare(address user)public view returns(uint256){
        // 计算用户占比
        return (liquidityOf[user] * 10000) / totalLiquidity; // 保留4位小数精度
    }
    function getUserAssets(address user)public view returns(uint256 revertEth,uint256 revertToken){
        revertEth=(getUserShare(user)*reserveEth)/10000;
        revertToken=(getUserShare(user)*reserveToken)/10000;
    }
    //手续费查询
    function getFeeRate()public view returns(uint256){
        return feeBps;
    }
    function calculateFee(uint256 amount)public view returns(uint256){
        return amount*feeBps/10000;
    }
    function getAmountInWithFee(uint256 amountOut, bool isEthToToken) public view returns (uint256) {
        uint256 reserveIn = isEthToToken ? reserveEth : reserveToken;
        uint256 reserveOut = isEthToToken ? reserveToken : reserveEth;
        require(reserveIn > 0 && reserveOut > 0, "NO_LIQ");
        require(amountOut > 0, "AMOUNT_OUT_ZERO");
        require(amountOut < reserveOut, "INSUFFICIENT_LIQUIDITY");
        
        // 恒定乘积公式：考虑手续费
        // (reserveIn + amountIn * (1 - fee)) * (reserveOut - amountOut) = reserveIn * reserveOut
        // amountIn = (reserveIn * amountOut * 10000) / ((reserveOut - amountOut) * (10000 - feeBps))
        
        uint256 numerator = reserveIn * amountOut * 10000;
        uint256 denominator = (reserveOut - amountOut) * (10000 - feeBps);
        
        return (numerator / denominator) + 1; // +1 防止精度损失
    }

	function getAmountOut(uint256 amountIn, bool isEthToToken) public view returns (uint256) {
		require(amountIn > 0, "AMOUNT_IN_ZERO");
        uint256 reserveIn = isEthToToken ? reserveEth : reserveToken;
        uint256 reserveOut = isEthToToken ? reserveToken : reserveEth;
        require(reserveIn > 0 && reserveOut > 0, "NO_LIQ");
        uint256 amountInWithFee = (amountIn * (10000 - feeBps)) / 10000;
        uint256 amountOut = (amountInWithFee * reserveOut) / (reserveIn + amountInWithFee);
        return amountOut;
	}

	// 交互函数（占位，后续你来实现）
	function addLiquidity(uint256 tokenAmountDesired, uint256 deadline)
		external
		payable
		nonReentrant
		returns (uint256 liquidityMinted)
	{
        require(block.timestamp <= deadline, "DEADLINE");
        require(msg.value>0,"ETH_ZERO");
        uint256 ethReserve = reserveEth;
        uint256 tokenReserve=reserveToken;
        if(ethReserve==0 && tokenReserve==0){
            require(tokenAmountDesired>0,"TOKEN_ZERO");
            token.safeTransferFrom(msg.sender, address(this), tokenAmountDesired);
            reserveToken+=tokenAmountDesired;
            reserveEth+=msg.value;
            liquidityMinted = Math.sqrt(msg.value*tokenAmountDesired);
            totalLiquidity = liquidityMinted;
            liquidityOf[msg.sender] = liquidityMinted;
            emit LiquidityAdded(msg.sender, msg.value, tokenAmountDesired, liquidityMinted);
        }else{
            uint256 tokenRequired=msg.value*tokenReserve/ethReserve;
            require(tokenAmountDesired>=tokenRequired,"token amount is not enough");
            token.safeTransferFrom(msg.sender, address(this), tokenRequired);
            uint256 mintedFromEth = msg.value * totalLiquidity / ethReserve;
            uint256 mintedFromToken = tokenRequired * totalLiquidity / tokenReserve;
            liquidityMinted=Math.min(mintedFromEth,mintedFromToken);
            reserveEth += msg.value;
            reserveToken += tokenRequired;
            liquidityOf[msg.sender] += liquidityMinted;
            totalLiquidity += liquidityMinted;
            emit LiquidityAdded(msg.sender, msg.value, tokenRequired, liquidityMinted);

        }
		return liquidityMinted;
	}

	function removeLiquidity(uint256 liquidity)
		external
		nonReentrant
		returns (uint256 ethOut, uint256 tokenOut)
	{
        require(liquidity>0,"liquidity = 0");
		require(liquidityOf[msg.sender]>=liquidity,"not allowed");
        ethOut = liquidity * reserveEth / totalLiquidity;
        tokenOut = liquidity * reserveToken / totalLiquidity;
        require(ethOut < reserveEth && tokenOut < reserveToken, "MIN_LIQ");

        reserveEth-=ethOut;
        reserveToken-=tokenOut;
        totalLiquidity-=liquidity;
        liquidityOf[msg.sender] -= liquidity;

        emit LiquidityRemoved(msg.sender, ethOut, tokenOut, liquidity);

        (bool ok, )=payable(msg.sender).call{value:ethOut}("");
        require(ok,"transfer eth failed");
        token.safeTransfer(msg.sender, tokenOut);
       
	}

	function swapExactETHForTokens(uint256 minOut, uint256 deadline)
		external
		payable
		nonReentrant
		returns (uint256 amountOut)
	{
		//check 
        require(block.timestamp<=deadline,"DEADLINE");
        require(msg.value>0,"NO_ETH");
        require(reserveEth>0&&reserveToken>0,"NO_LIQ");
        //compute
        amountOut = getAmountOut(msg.value, true);
        require(amountOut <= reserveToken, "INSUFFICIENT_ETH");
        require(amountOut>=minOut,"SLIPPAGE");
        //effects
        reserveEth+=msg.value;
        reserveToken-=amountOut;
        token.safeTransfer(msg.sender, amountOut);
        emit Swapped(msg.sender, true, msg.value, amountOut, reserveEth, reserveToken);

        return amountOut;
	}

	function swapExactTokensForETH(uint256 amountIn, uint256 minOut, uint256 deadline)
		external
		nonReentrant
		returns (uint256 amountOut)
	{
		//check 
        require(block.timestamp<=deadline,"DEADLINE");
        require(reserveEth>0&&reserveToken>0,"NO_LIQ");
        require(amountIn > 0, "NO_TOKEN_IN");
        //compute
        amountOut = getAmountOut(amountIn, false);
        require(amountOut <= reserveEth, "INSUFFICIENT_TOKEN");
        require(amountOut>=minOut,"SLIPPAGE");
        //effects
        reserveEth-=amountOut;
        reserveToken+=amountIn;
        token.safeTransferFrom(msg.sender, address(this), amountIn);
        (bool ok, )=payable(msg.sender).call{value:amountOut}("");
        require(ok,"ETH_TRANSFER_FAIL");
        emit Swapped(msg.sender, false, amountIn, amountOut, reserveEth, reserveToken);

		return amountOut;
	}

}