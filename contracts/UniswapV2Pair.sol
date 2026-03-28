//SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract UniswapV2Pair is ReentrancyGuard {
    using SafeERC20 for IERC20;
    address public token0;
    address public token1;
    uint256 public reserve0;
    uint256 public reserve1;
    uint256 public totalLiquidity;
    //TWAP状态
    uint256 public price0CumulativeLast;
    uint256 public price1CumulativeLast;
    uint32 public blockTimestampLast;


    mapping(address => uint256) public liquidityOf;
    uint256 public constant feeBps = 30;
    event LiquidityAdded(address indexed sender, uint256 token0In, uint256 token1In, uint256 liquidityMinted);
    event LiquidityRemoved(address indexed sender, uint256 token0Out, uint256 token1Out, uint256 liquidityBurned);
    event Swapped(address indexed sender, bool isToken0ToToken1, uint256 amountIn, uint256 amountOut, uint256 newReserve0, uint256 newReserve1);
    constructor() {
        // 空构造函数，使用initialize函数初始化
    }
    
    // 初始化函数（由工厂合约调用）
    function initialize(address _token0, address _token1) external {
        require(token0 == address(0) && token1 == address(0), "ALREADY_INITIALIZED");
        require(_token0 != address(0) && _token1 != address(0), "ZERO_ADDRESS");
        require(_token0 != _token1, "IDENTICAL_ADDRESSES");
        
        token0 = _token0;
        token1 = _token1;
    }
    function update(uint256 _reserve0,uint256 _reserve1,uint256 blockTimestamp) private {
        uint32 current = uint32(blockTimestamp);
        uint32 elapsed = current - blockTimestampLast; // uint32 下自动环绕
        if (elapsed > 0 && _reserve0 > 0 && _reserve1 > 0) {
            // 使用 UQ112x112 定点：price0 = (reserve1 << 112) / reserve0
            uint256 price0UQ = (uint256(_reserve1) << 112) / _reserve0;
            uint256 price1UQ = (uint256(_reserve0) << 112) / _reserve1;
            price0CumulativeLast += price0UQ * elapsed;
            price1CumulativeLast += price1UQ * elapsed;
        }
        blockTimestampLast = current;
    }
    function getReserves() external view returns(uint256,uint256){
        return (reserve0,reserve1);
    }

    // 返回“截至当前时刻”的累计价格与当前时间戳（把瞬时价 * (now - last) 临时加上）
    function currentCumulativePrices() external view returns (
        uint256 price0Cumulative,
        uint256 price1Cumulative,
        uint32 currentTimestamp
    ) {
        price0Cumulative = price0CumulativeLast;
        price1Cumulative = price1CumulativeLast;
        currentTimestamp = uint32(block.timestamp);
        uint32 elapsed = currentTimestamp - blockTimestampLast;
        if (elapsed > 0 && reserve0 > 0 && reserve1 > 0) {
            uint256 price0UQ = (uint256(reserve1) << 112) / reserve0;
            uint256 price1UQ = (uint256(reserve0) << 112) / reserve1;
            price0Cumulative += price0UQ * elapsed;
            price1Cumulative += price1UQ * elapsed;
        }
    }

    // 基于“外部提供的起始观测点”计算 TWAP 报价
    // 用法：
    //  1) t0 观测：读取 pair.currentCumulativePrices() 记录 {price{0,1}CumulativeStart, tsStart}
    //  2) 经过一段时间后在 t1 再调用当前函数，内部会读取“截至当前”的累计，与起点做差/时间差得到 TWAP
    function consultFrom(
        bool tokenInIs0,
        uint256 amountIn,
        uint256 price0CumulativeStart,
        uint256 price1CumulativeStart,
        uint32 timestampStart
    ) external view returns (uint256 amountOut) {
        (uint256 price0CumulativeNow, uint256 price1CumulativeNow, uint32 tsNow) = this.currentCumulativePrices();
        require(tsNow > timestampStart, "NO_ELAPSED");
        uint32 elapsed = tsNow - timestampStart;
        if (tokenInIs0) {
            uint256 twapUQ = (price0CumulativeNow - price0CumulativeStart) / elapsed; // UQ112x112
            amountOut = (amountIn * twapUQ) >> 112;
        } else {
            uint256 twapUQ = (price1CumulativeNow - price1CumulativeStart) / elapsed; // UQ112x112
            amountOut = (amountIn * twapUQ) >> 112;
        }
    }

    function sync() external {
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));

        reserve0 = balance0;
        reserve1 = balance1;
        //更新TWAP累计价格
        update(balance0,balance1,block.timestamp);
    }

    function skim(address to) external {
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));

        uint256 amount0 = balance0 - reserve0;
        uint256 amount1 = balance1 - reserve1;

        if(amount0 > 0) IERC20(token0).safeTransfer(to,amount0); 
        if(amount1 > 0) IERC20(token1).safeTransfer(to,amount1); 
    }

    function addLiquidity(uint256 token0AmountDesired,uint256 token1AmountDesired,uint256 deadline) external returns(uint256 liquidityMinted) {
        require(block.timestamp <= deadline,"DEADLINE");
        require(token0AmountDesired>0,"TOKEN0_ZERO");
        require(token1AmountDesired>0,"TOKEN1_ZERO");
        update(reserve0, reserve1, block.timestamp);
        uint256 Reserve0=reserve0;
        uint256 Reserve1=reserve1;
        if(Reserve0==0&&Reserve1==0){
            IERC20(token0).safeTransferFrom(msg.sender,address(this),token0AmountDesired);
            IERC20(token1).safeTransferFrom(msg.sender,address(this),token1AmountDesired);
            reserve0+=token0AmountDesired;
            reserve1+=token1AmountDesired;
            liquidityMinted=Math.sqrt(token0AmountDesired*token1AmountDesired);
            totalLiquidity=liquidityMinted;
            liquidityOf[msg.sender]=liquidityMinted;
            emit LiquidityAdded(msg.sender,token0AmountDesired,token1AmountDesired,liquidityMinted);
        } else{
            uint256 token0Required=token1AmountDesired*Reserve0/Reserve1;
            require(token0AmountDesired>=token0Required,"token0 amount is not enough");
            IERC20(token0).safeTransferFrom(msg.sender,address(this),token0Required);
            IERC20(token1).safeTransferFrom(msg.sender,address(this),token1AmountDesired);
            uint256 mintedFromToken0=token0AmountDesired*totalLiquidity/Reserve0;
            uint256 mintedFromToken1=token1AmountDesired*totalLiquidity/Reserve1;
            liquidityMinted=Math.min(mintedFromToken0,mintedFromToken1);
            reserve0+=token0Required;
            reserve1+=token1AmountDesired;
            liquidityOf[msg.sender]+=liquidityMinted;
            totalLiquidity+=liquidityMinted;
            emit LiquidityAdded(msg.sender,token0Required,token1AmountDesired,liquidityMinted);
        }
        return liquidityMinted;
    }
    function removeLiquidity(uint256 liquidity,uint256 deadline) external returns(uint256 token0Out,uint256 token1Out){
        require(liquidity>0,"LIQUIDITY_ZERO");
        require(liquidityOf[msg.sender]>=liquidity,"NOT_ALLOWED");
        require(block.timestamp<=deadline,"DEADLINE");
        update(reserve0, reserve1, block.timestamp);
        token0Out=liquidity*reserve0/totalLiquidity;
        token1Out=liquidity*reserve1/totalLiquidity;
        require(token0Out>0&&token1Out>0,"MIN_LIQ");
        reserve0-=token0Out;
        reserve1-=token1Out;
        totalLiquidity-=liquidity;
        liquidityOf[msg.sender]-=liquidity;
        emit LiquidityRemoved(msg.sender,token0Out,token1Out,liquidity);
        IERC20(token0).safeTransfer(msg.sender,token0Out);
        IERC20(token1).safeTransfer(msg.sender,token1Out);
        return (token0Out,token1Out);
    }
    function getAmountOut(uint256 amountIn,bool isToken0Totoken1) public view returns(uint256 amountOut){
        require(amountIn>0,"AMOUNT_IN_ZERO");
        uint256 reserveIn=isToken0Totoken1?reserve0:reserve1;
        uint256 reserveOut=isToken0Totoken1?reserve1:reserve0;
        require(reserveIn>0&&reserveOut>0,"NO_LIQ");
        uint256 amountInWithFee=amountIn*(10000-feeBps)/10000;
        amountOut=(amountInWithFee*reserveOut)/(reserveIn+amountInWithFee);
        return amountOut;
    }
    function swapExactToken0ForToken1(uint256 amountIn,uint256 minOut,uint256 deadline) external returns(uint256 amountOut){
        require(block.timestamp<=deadline,"DEADLINE");
        require(amountIn>0,"AMOUNT_IN_ZERO");
        require(reserve0>0&&reserve1>0,"NO_LIQ");
        update(reserve0, reserve1, block.timestamp);
        amountOut=getAmountOut(amountIn,true);
        require(amountOut>=minOut,"SLIPPAGE");
        IERC20(token0).safeTransferFrom(msg.sender,address(this),amountIn);
        IERC20(token1).safeTransfer(msg.sender,amountOut);
        reserve0+=amountIn;
        reserve1-=amountOut;
        emit Swapped(msg.sender,true,amountIn,amountOut,reserve0,reserve1);
        return amountOut;
    }
    function swapExactToken1ForToken0(uint256 amountIn,uint256 minOut,uint256 deadline) external returns(uint256 amountOut){
        require(block.timestamp<=deadline,"DEADLINE");
        require(amountIn>0,"AMOUNT_IN_ZERO");
        require(reserve0>0&&reserve1>0,"NO_LIQ");
        update(reserve0, reserve1, block.timestamp);
        amountOut=getAmountOut(amountIn,false);
        require(amountOut>=minOut,"SLIPPAGE");
        IERC20(token1).safeTransferFrom(msg.sender,address(this),amountIn);
        IERC20(token0).safeTransfer(msg.sender,amountOut);
        reserve0-=amountOut;
        reserve1+=amountIn;
        emit Swapped(msg.sender,false,amountIn,amountOut,reserve0,reserve1);
        return amountOut;
    }

    function getUserLiquidity(address user) public view returns (uint256){
        return liquidityOf[user];
    }
    function getUserShare(address user) public view returns (uint256){
        return (liquidityOf[user]*10000)/totalLiquidity;
    }
    function getUserAssets(address user) public view returns (uint256 token0Amount,uint256 token1Amount){
        token0Amount=(getUserShare(user)*reserve0)/10000;
        token1Amount=(getUserShare(user)*reserve1)/10000;
    }
    
    // 价格查询函数
    function getPriceToken1PerToken0() public view returns(uint256){
        require(reserve0>0,"no price");
        return (reserve1*1e18)/reserve0;
    }
    
    function getPriceToken0PerToken1() public view returns(uint256){
        require(reserve1>0,"no price");
        return (reserve0*1e18)/reserve1;
    }
    
    // 手续费查询
    function getFeeRate() public pure returns(uint256){
        return feeBps;
    }
    
    function calculateFee(uint256 amount) public pure returns(uint256){
        return (amount*feeBps)/10000;
    }
    
    // 通用swap函数（更灵活）
    function swap(uint256 amount0Out, uint256 amount1Out, address to) external nonReentrant {
        require(amount0Out > 0 || amount1Out > 0, "INSUFFICIENT_OUTPUT_AMOUNT");
        require(amount0Out < reserve0 && amount1Out < reserve1, "INSUFFICIENT_LIQUIDITY");
        require(to != address(0) && to != address(token0) && to != address(token1), "INVALID_TO");
        update(reserve0, reserve1, block.timestamp);
        
        if (amount0Out > 0) IERC20(token0).safeTransfer(to, amount0Out);
        if (amount1Out > 0) IERC20(token1).safeTransfer(to, amount1Out);
        
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));
        
        uint256 amount0In = balance0 > reserve0 - amount0Out ? balance0 - (reserve0 - amount0Out) : 0;
        uint256 amount1In = balance1 > reserve1 - amount1Out ? balance1 - (reserve1 - amount1Out) : 0;
        
        require(amount0In > 0 || amount1In > 0, "INSUFFICIENT_INPUT_AMOUNT");
        
        uint256 balance0Adjusted = balance0 * 10000 - amount0In * feeBps;
        uint256 balance1Adjusted = balance1 * 10000 - amount1In * feeBps;
        
        require(balance0Adjusted * balance1Adjusted >= uint256(reserve0) * reserve1 * 10000**2, "K");
        
        reserve0 = balance0;
        reserve1 = balance1;
        
        emit Swapped(msg.sender, amount0In > 0, amount0In > 0 ? amount0In : amount1In, amount0In > 0 ? amount1Out : amount0Out, reserve0, reserve1);
    }


}

